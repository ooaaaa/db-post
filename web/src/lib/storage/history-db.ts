/**
 * 查询历史 IndexedDB 存储层
 * 两个 object store：records（索引元信息）+ results（结果大数据，单独存）
 */

import { openDB, type IDBPDatabase } from 'idb'

// === 类型定义 ===

/** 查询记录（列表展示用，体积小） */
export interface QueryRecord {
  id: string
  connId: string
  sql: string
  timestamp: number
  duration: number
  status: 'success' | 'error'
  error?: string
  rowCount: number
  columns?: string[]
  /** 关联的结果数据 key，仅 status=success 且结果未超限时有值 */
  resultId?: string
}

/** 查询结果列定义 */
export interface ResultColumn {
  name: string
  type?: string
}

/** 查询结果数据（大对象，按需加载） */
export interface QueryResultData {
  id: string
  columns: ResultColumn[]
  rows: Record<string, unknown>[]
}

// === 常量 ===

const DB_NAME = 'dbx-history'
const DB_VERSION = 1
const STORE_RECORDS = 'records'
const STORE_RESULTS = 'results'

/** 最多保留记录数 */
const MAX_RECORDS = 1000
/** 最多保留结果数 */
const MAX_RESULTS = 200
/** 单个结果超过此大小(字节)不存储 */
const MAX_RESULT_SIZE = 1 * 1024 * 1024 // 1MB


// === 数据库初始化 ===

let dbPromise: Promise<IDBPDatabase> | null = null

function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        // 记录表：按 timestamp 索引，按 connId 索引
        if (!db.objectStoreNames.contains(STORE_RECORDS)) {
          const store = db.createObjectStore(STORE_RECORDS, { keyPath: 'id' })
          store.createIndex('by-time', 'timestamp')
          store.createIndex('by-conn', 'connId')
        }
        // 结果表：仅 id 主键
        if (!db.objectStoreNames.contains(STORE_RESULTS)) {
          db.createObjectStore(STORE_RESULTS, { keyPath: 'id' })
        }
      },
    })
  }
  return dbPromise
}

// === ID 生成 ===

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

// === 写入 ===

export interface AddHistoryParams {
  connId: string
  sql: string
  duration: number
  status: 'success' | 'error'
  error?: string
  rowCount: number
  columns?: string[]
  rows?: Record<string, unknown>[]
}

/**
 * 添加一条查询历史
 * 如果有 rows 且大小合理，同时存储结果数据
 */
export async function addQueryHistory(params: AddHistoryParams): Promise<void> {
  const db = await getDB()
  const id = generateId()

  let resultId: string | undefined
  // 判断是否存储结果
  if (params.status === 'success' && params.rows && params.rows.length > 0) {
    const resultJson = JSON.stringify(params.rows)
    if (resultJson.length <= MAX_RESULT_SIZE) {
      resultId = id
      const resultData: QueryResultData = {
        id: resultId,
        columns: (params.columns || []).map((name) => ({ name })),
        rows: params.rows,
      }
      await db.put(STORE_RESULTS, resultData)
    }
  }

  const record: QueryRecord = {
    id,
    connId: params.connId,
    sql: params.sql,
    timestamp: Date.now(),
    duration: params.duration,
    status: params.status,
    error: params.error,
    rowCount: params.rowCount,
    columns: params.columns,
    resultId,
  }
  await db.put(STORE_RECORDS, record)

  // 容量淘汰
  await pruneRecords(db)
  await pruneResults(db)
}


// === 查询 ===

/** 获取历史记录列表（按时间倒序） */
export async function getQueryHistory(options?: {
  connId?: string
  keyword?: string
  limit?: number
  offset?: number
}): Promise<QueryRecord[]> {
  const db = await getDB()
  const { connId, keyword, limit = 100, offset = 0 } = options || {}

  let records: QueryRecord[]
  if (connId) {
    records = await db.getAllFromIndex(STORE_RECORDS, 'by-conn', connId)
  } else {
    records = await db.getAll(STORE_RECORDS)
  }

  // 按时间倒序
  records.sort((a, b) => b.timestamp - a.timestamp)

  // 关键词过滤
  if (keyword) {
    const lower = keyword.toLowerCase()
    records = records.filter((r) => r.sql.toLowerCase().includes(lower))
  }

  // 分页
  return records.slice(offset, offset + limit)
}

/** 获取历史记录总数 */
export async function getQueryHistoryCount(connId?: string): Promise<number> {
  const db = await getDB()
  if (connId) {
    return db.countFromIndex(STORE_RECORDS, 'by-conn', connId)
  }
  return db.count(STORE_RECORDS)
}

/** 根据 resultId 加载结果数据 */
export async function getQueryResult(resultId: string): Promise<QueryResultData | undefined> {
  const db = await getDB()
  return db.get(STORE_RESULTS, resultId)
}

/** 清空所有历史 */
export async function clearQueryHistory(): Promise<void> {
  const db = await getDB()
  await db.clear(STORE_RECORDS)
  await db.clear(STORE_RESULTS)
}

/** 删除单条记录 */
export async function deleteQueryRecord(id: string): Promise<void> {
  const db = await getDB()
  const record = await db.get(STORE_RECORDS, id) as QueryRecord | undefined
  if (record?.resultId) {
    await db.delete(STORE_RESULTS, record.resultId)
  }
  await db.delete(STORE_RECORDS, id)
}


// === 容量淘汰 ===

async function pruneRecords(db: IDBPDatabase): Promise<void> {
  const count = await db.count(STORE_RECORDS)
  if (count <= MAX_RECORDS) return

  // 按时间正序取所有 key，删除最老的
  const allKeys = await db.getAllKeysFromIndex(STORE_RECORDS, 'by-time')
  const deleteCount = count - MAX_RECORDS
  for (let i = 0; i < deleteCount; i++) {
    const record = await db.get(STORE_RECORDS, allKeys[i]) as QueryRecord | undefined
    if (record?.resultId) {
      await db.delete(STORE_RESULTS, record.resultId)
    }
    await db.delete(STORE_RECORDS, allKeys[i])
  }
}

async function pruneResults(db: IDBPDatabase): Promise<void> {
  const count = await db.count(STORE_RESULTS)
  if (count <= MAX_RESULTS) return

  // 结果表没有时间索引，用 key 排序（key 包含时间戳前缀）
  const allKeys = await db.getAllKeys(STORE_RESULTS)
  const sorted = (allKeys as string[]).sort()
  const deleteCount = count - MAX_RESULTS
  for (let i = 0; i < deleteCount; i++) {
    await db.delete(STORE_RESULTS, sorted[i])
  }
}

// === 从 localStorage 迁移 ===

export async function migrateFromLocalStorage(): Promise<void> {
  const raw = localStorage.getItem('dbx:history')
  if (!raw) return

  try {
    const oldHistory: Array<{
      id: string
      connId: string
      sql: string
      duration: number
      rowCount: number
      error?: string
      timestamp: number
    }> = JSON.parse(raw)

    const db = await getDB()
    for (const entry of oldHistory) {
      const record: QueryRecord = {
        id: entry.id,
        connId: entry.connId,
        sql: entry.sql,
        timestamp: entry.timestamp,
        duration: entry.duration,
        status: entry.error ? 'error' : 'success',
        error: entry.error,
        rowCount: entry.rowCount,
      }
      await db.put(STORE_RECORDS, record)
    }

    // 迁移完成，删除旧数据
    localStorage.removeItem('dbx:history')
  } catch {
    // 迁移失败静默忽略，不影响使用
  }
}

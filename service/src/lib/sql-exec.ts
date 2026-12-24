/**
 * SQL 执行编排
 * 负责单条、批量、事务的执行流程，与具体数据库无关
 */

import type { DbDriver, QueryResult, SqlSession } from '../drivers/sql/types.js'
import { QueryError } from '../drivers/sql/types.js'

/** 把 sql 字段归一化为语句数组 */
export function normalizeSql(sql: string | string[]): string[] {
  return Array.isArray(sql) ? sql : [sql]
}

/** 批量执行结果 */
export interface BatchResult {
  results: QueryResult[]
  /** 是否在事务中执行 */
  transaction: boolean
  /** 总耗时，毫秒 */
  duration: number
}

/**
 * 在单个会话内顺序执行多条语句
 * transaction 为 true 时整体包裹事务，任一失败回滚
 */
export async function executeStatements(
  session: SqlSession,
  driver: DbDriver,
  statements: string[],
  maxRows: number,
  transaction: boolean,
): Promise<BatchResult> {
  const start = Date.now()

  if (transaction && !driver.dialect.supportsTransaction) {
    throw new QueryError('当前数据库不支持事务', Date.now() - start)
  }

  const results: QueryResult[] = []

  if (!transaction) {
    for (const sql of statements) {
      results.push(await session.query(sql, maxRows))
    }
    return { results, transaction: false, duration: Date.now() - start }
  }

  await session.exec(driver.dialect.beginSql)
  try {
    for (const sql of statements) {
      results.push(await session.query(sql, maxRows))
    }
    await session.exec(driver.dialect.commitSql)
  } catch (err) {
    // 回滚失败不能掩盖原始错误
    await session.exec(driver.dialect.rollbackSql).catch(() => {})
    throw err
  }

  return { results, transaction: true, duration: Date.now() - start }
}

/** 连接测试结果 */
export interface PingResult {
  ok: true
  duration: number
  serverVersion?: string
}

/** 从 ping 查询结果中提取服务端版本 */
export function extractServerVersion(result: QueryResult): string | undefined {
  const row = result.rows[0]
  if (!row) return undefined
  const value = Object.values(row)[0]
  return typeof value === 'string' ? value : value === undefined || value === null ? undefined : String(value)
}

/** 执行连通性探测 */
export async function pingSession(session: SqlSession, driver: DbDriver): Promise<PingResult> {
  const start = Date.now()
  let result: QueryResult
  try {
    result = await session.query(driver.dialect.pingSql, 1)
  } catch (err) {
    const fallback = driver.dialect.pingFallbackSql
    if (!fallback) throw err
    try {
      result = await session.query(fallback, 1)
    } catch {
      // 回退也失败时抛原始错误，避免掩盖真实原因
      throw err
    }
  }
  return {
    ok: true,
    duration: Date.now() - start,
    serverVersion: extractServerVersion(result),
  }
}

/** 判断请求是否要求 NDJSON 流式响应 */
export function wantsNdjson(acceptHeader: string | undefined): boolean {
  if (!acceptHeader) return false
  return acceptHeader.split(',').some((part) => part.trim().toLowerCase().startsWith('application/x-ndjson'))
}

/** NDJSON 单行序列化，每行一个 JSON 对象 */
export function toNdjsonLine(value: unknown): string {
  return `${JSON.stringify(value)}\n`
}

/**
 * 把查询结果编码为 NDJSON 文本
 * 首行输出元信息，其后每行一条数据
 */
export function encodeNdjson(result: QueryResult): string {
  // 带上 totalFetched 与 truncated，客户端才能判断 10000 行硬上限是否发生截断
  const meta = {
    type: 'meta' as const,
    columns: result.columns,
    rowCount: result.rowCount,
    command: result.command,
    totalFetched: result.totalFetched,
    truncated: result.truncated,
    duration: result.duration,
  }
  const lines = [toNdjsonLine(meta)]
  for (const row of result.rows) {
    lines.push(toNdjsonLine({ type: 'row', data: row }))
  }
  return lines.join('')
}

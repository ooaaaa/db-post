/**
 * SQLite 元数据查询
 * 使用 PRAGMA 和 sqlite_master 获取元数据
 */

import type { Connection, DbObject, ColumnInfo, IndexInfo, TriggerInfo } from '../types'
import { request } from '../../api/client'

interface RawSQLResponse {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  duration: number
}

function buildConnectionParams(conn: Connection) {
  if (conn.dbType !== 'sqlite') throw new Error('非 sqlite 连接')
  return { path: conn.path, mode: conn.mode }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/sqlite/sql', { connection: buildConnectionParams(conn), sql })
}

/** 获取所有数据库对象 */
export async function fetchAllObjects(conn: Connection): Promise<DbObject[]> {
  const [tables, views, triggers] = await Promise.all([
    fetchTables(conn),
    fetchViews(conn),
    fetchTriggers(conn),
  ])
  return [...tables, ...views, ...triggers]
}

export async function fetchTables(conn: Connection): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `)
  return result.rows.map((r) => ({
    type: 'table' as const,
    schema: 'main',
    name: r.name as string,
  }))
}

export async function fetchViews(conn: Connection): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT name FROM sqlite_master
    WHERE type = 'view'
    ORDER BY name
  `)
  return result.rows.map((r) => ({
    type: 'view' as const,
    schema: 'main',
    name: r.name as string,
  }))
}

export async function fetchTriggers(conn: Connection): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT name, tbl_name as table_name FROM sqlite_master
    WHERE type = 'trigger'
    ORDER BY name
  `)
  return result.rows.map((r) => ({
    type: 'trigger' as const,
    schema: 'main',
    name: r.name as string,
    tableName: r.table_name as string,
  }))
}

/** 获取表字段详情 */
export async function fetchTableColumns(conn: Connection, tableName: string): Promise<ColumnInfo[]> {
  const result = await query(conn, `PRAGMA table_info("${tableName}")`)

  // 获取外键信息
  const fkResult = await query(conn, `PRAGMA foreign_key_list("${tableName}")`)
  const fkMap = new Map(fkResult.rows.map((r) => [
    r.from as string,
    { table: r.table as string, column: r.to as string },
  ]))

  return result.rows.map((row, idx) => ({
    name: row.name as string,
    type: (row.type as string) || 'TEXT',
    nullable: !(row.notnull as number),
    defaultValue: row.dflt_value as string | null,
    isPrimaryKey: Boolean(row.pk as number),
    isForeignKey: fkMap.has(row.name as string),
    foreignKeyRef: fkMap.get(row.name as string),
    isUnique: false, // SQLite PRAGMA 不直接提供此信息
    hasIndex: Boolean(row.pk as number),
    comment: null, // SQLite 不支持列注释
    ordinalPosition: idx + 1,
  }))
}

/** 获取表索引 */
export async function fetchTableIndexes(conn: Connection, tableName: string): Promise<IndexInfo[]> {
  const result = await query(conn, `PRAGMA index_list("${tableName}")`)
  const indexes: IndexInfo[] = []

  for (const row of result.rows) {
    const indexName = row.name as string
    const infoResult = await query(conn, `PRAGMA index_info("${indexName}")`)
    const columns = infoResult.rows.map((r) => r.name as string)

    indexes.push({
      name: indexName,
      type: row.unique ? 'UNIQUE' : 'btree',
      columns,
      definition: `CREATE INDEX "${indexName}" ON "${tableName}" (${columns.join(', ')})`,
      isUnique: Boolean(row.unique),
    })
  }

  return indexes
}

/** 获取触发器详情 */
export async function fetchTriggerDetails(conn: Connection, triggerName: string): Promise<TriggerInfo | null> {
  const result = await query(conn, `
    SELECT name, tbl_name, sql as definition FROM sqlite_master
    WHERE type = 'trigger' AND name = '${triggerName}'
  `)
  if (result.rows.length === 0) return null
  const row = result.rows[0]
  return {
    name: row.name as string,
    tableName: row.tbl_name as string,
    event: '',
    timing: '',
    definition: row.definition as string,
  }
}

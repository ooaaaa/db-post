/**
 * MySQL 元数据查询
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
  if (conn.dbType !== 'mysql') throw new Error('非 mysql 连接')
  return { host: conn.host, port: conn.port, database: conn.database, user: conn.user, password: conn.password, charset: conn.charset }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/mysql/sql', { connection: buildConnectionParams(conn), sql })
}

/** 获取所有数据库对象 */
export async function fetchAllObjects(conn: Connection): Promise<DbObject[]> {
  // MySQL 没有 schema 层级，database 即 schema
  const [tables, views, functions, procedures, triggers] = await Promise.all([
    fetchTables(conn),
    fetchViews(conn),
    fetchFunctions(conn),
    fetchProcedures(conn),
    fetchTriggers(conn),
  ])
  return [...tables, ...views, ...functions, ...procedures, ...triggers]
}

export async function fetchTables(conn: Connection): Promise<DbObject[]> {
  if (conn.dbType !== 'mysql') return []
  const result = await query(conn, `
    SELECT TABLE_NAME as name, TABLE_COMMENT as comment, TABLE_ROWS as row_count
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = '${conn.database}' AND TABLE_TYPE = 'BASE TABLE'
    ORDER BY TABLE_NAME
  `)
  return result.rows.map((r) => ({
    type: 'table' as const,
    schema: conn.dbType === 'mysql' ? conn.database : '',
    name: r.name as string,
    comment: r.comment as string | undefined,
    rowCount: Number(r.row_count) || 0,
  }))
}

export async function fetchViews(conn: Connection): Promise<DbObject[]> {
  if (conn.dbType !== 'mysql') return []
  const result = await query(conn, `
    SELECT TABLE_NAME as name, VIEW_DEFINITION as definition
    FROM information_schema.VIEWS
    WHERE TABLE_SCHEMA = '${conn.database}'
    ORDER BY TABLE_NAME
  `)
  return result.rows.map((r) => ({
    type: 'view' as const,
    schema: conn.database,
    name: r.name as string,
  }))
}

export async function fetchFunctions(conn: Connection): Promise<DbObject[]> {
  if (conn.dbType !== 'mysql') return []
  const result = await query(conn, `
    SELECT ROUTINE_NAME as name, DTD_IDENTIFIER as return_type, ROUTINE_COMMENT as comment
    FROM information_schema.ROUTINES
    WHERE ROUTINE_SCHEMA = '${conn.database}' AND ROUTINE_TYPE = 'FUNCTION'
    ORDER BY ROUTINE_NAME
  `)
  return result.rows.map((r) => ({
    type: 'function' as const,
    schema: conn.database,
    name: r.name as string,
    returnType: r.return_type as string,
    comment: r.comment as string | undefined,
  }))
}

export async function fetchProcedures(conn: Connection): Promise<DbObject[]> {
  if (conn.dbType !== 'mysql') return []
  const result = await query(conn, `
    SELECT ROUTINE_NAME as name, ROUTINE_COMMENT as comment
    FROM information_schema.ROUTINES
    WHERE ROUTINE_SCHEMA = '${conn.database}' AND ROUTINE_TYPE = 'PROCEDURE'
    ORDER BY ROUTINE_NAME
  `)
  return result.rows.map((r) => ({
    type: 'procedure' as const,
    schema: conn.database,
    name: r.name as string,
    comment: r.comment as string | undefined,
  }))
}

export async function fetchTriggers(conn: Connection): Promise<DbObject[]> {
  if (conn.dbType !== 'mysql') return []
  const result = await query(conn, `
    SELECT TRIGGER_NAME as name, EVENT_OBJECT_TABLE as table_name,
      ACTION_TIMING as timing, EVENT_MANIPULATION as event
    FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA = '${conn.database}'
    ORDER BY TRIGGER_NAME
  `)
  return result.rows.map((r) => ({
    type: 'trigger' as const,
    schema: conn.database,
    name: r.name as string,
    tableName: r.table_name as string,
    event: `${r.timing} ${r.event}`,
  }))
}

/** 获取表字段详情 */
export async function fetchTableColumns(conn: Connection, tableName: string): Promise<ColumnInfo[]> {
  if (conn.dbType !== 'mysql') return []
  const result = await query(conn, `
    SELECT
      c.COLUMN_NAME as name,
      c.COLUMN_TYPE as type,
      c.IS_NULLABLE = 'YES' as nullable,
      c.COLUMN_DEFAULT as default_value,
      c.ORDINAL_POSITION as ordinal_position,
      c.COLUMN_COMMENT as comment,
      c.COLUMN_KEY = 'PRI' as is_primary_key,
      c.COLUMN_KEY = 'UNI' as is_unique,
      c.COLUMN_KEY = 'MUL' as has_index
    FROM information_schema.COLUMNS c
    WHERE c.TABLE_SCHEMA = '${conn.database}' AND c.TABLE_NAME = '${tableName}'
    ORDER BY c.ORDINAL_POSITION
  `)

  // 获取外键信息
  const fkResult = await query(conn, `
    SELECT COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = '${conn.database}' AND TABLE_NAME = '${tableName}'
      AND REFERENCED_TABLE_NAME IS NOT NULL
  `)
  const fkMap = new Map(fkResult.rows.map((r) => [
    r.COLUMN_NAME as string,
    { table: r.REFERENCED_TABLE_NAME as string, column: r.REFERENCED_COLUMN_NAME as string },
  ]))

  return result.rows.map((row) => ({
    name: row.name as string,
    type: row.type as string,
    nullable: Boolean(row.nullable),
    defaultValue: row.default_value as string | null,
    isPrimaryKey: Boolean(row.is_primary_key),
    isForeignKey: fkMap.has(row.name as string),
    foreignKeyRef: fkMap.get(row.name as string),
    isUnique: Boolean(row.is_unique),
    hasIndex: Boolean(row.has_index) || Boolean(row.is_primary_key) || Boolean(row.is_unique),
    comment: row.comment as string | null,
    ordinalPosition: row.ordinal_position as number,
  }))
}

/** 获取表索引 */
export async function fetchTableIndexes(conn: Connection, tableName: string): Promise<IndexInfo[]> {
  if (conn.dbType !== 'mysql') return []
  const result = await query(conn, `SHOW INDEX FROM \`${tableName}\``)

  // 按索引名分组
  const indexMap = new Map<string, { name: string; columns: string[]; unique: boolean; type: string }>()
  for (const row of result.rows) {
    const name = row.Key_name as string
    if (!indexMap.has(name)) {
      indexMap.set(name, {
        name,
        columns: [],
        unique: !(row.Non_unique as number),
        type: row.Index_type as string,
      })
    }
    indexMap.get(name)!.columns.push(row.Column_name as string)
  }

  return Array.from(indexMap.values()).map((idx) => ({
    name: idx.name,
    type: idx.name === 'PRIMARY' ? 'PRIMARY KEY' : idx.unique ? 'UNIQUE' : idx.type,
    columns: idx.columns,
    definition: `${idx.type} (${idx.columns.join(', ')})`,
    isUnique: idx.unique,
  }))
}

/** 获取触发器详情 */
export async function fetchTriggerDetails(conn: Connection, triggerName: string): Promise<TriggerInfo | null> {
  if (conn.dbType !== 'mysql') return null
  const result = await query(conn, `
    SELECT TRIGGER_NAME as name, EVENT_OBJECT_TABLE as table_name,
      ACTION_TIMING as timing, EVENT_MANIPULATION as event,
      ACTION_STATEMENT as definition
    FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA = '${conn.database}' AND TRIGGER_NAME = '${triggerName}'
  `)
  if (result.rows.length === 0) return null
  const row = result.rows[0]
  return {
    name: row.name as string,
    tableName: row.table_name as string,
    event: row.event as string,
    timing: row.timing as string,
    definition: row.definition as string,
  }
}

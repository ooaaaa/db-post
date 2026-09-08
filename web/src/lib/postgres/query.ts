/**
 * SQL 查询与表结构相关的高层 API
 * 基于 postgres 模块封装，提供业务层直接使用的函数
 */

import { postgres } from './client'
import type { Connection } from '../store'

export interface SqlResult {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  command?: string
  duration: number
  totalFetched?: number
  truncated?: boolean
  message?: string
}

/**
 * 执行 SQL
 */
export async function executeSql(conn: Connection, sql: string): Promise<SqlResult> {
  const result = await postgres.query(conn, sql)

  return {
    columns: result.columns,
    rows: result.rows as unknown as Record<string, unknown>[],
    rowCount: result.rowCount,
    command: result.command,
    duration: result.duration,
    totalFetched: result.totalFetched,
    truncated: result.truncated,
    message: result.message,
  }
}

/**
 * 测试连接（执行简单查询），失败时抛出错误
 */
export async function testConnection(conn: Connection): Promise<void> {
  const result = await postgres.ping(conn)
  if (!result.ok) {
    throw new Error(result.message || '连接失败')
  }
}

/**
 * 获取 schema 列表
 */
export async function fetchSchemas(conn: Connection): Promise<string[]> {
  const result = await executeSql(conn, `
    SELECT schema_name FROM information_schema.schemata
    WHERE schema_name NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    ORDER BY schema_name
  `)
  return result.rows.map((r) => r.schema_name as string)
}

/**
 * 获取表结构
 */
export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
  isForeignKey: boolean
  comment: string | null
}

export async function fetchColumns(conn: Connection, table: string, schema = 'public'): Promise<ColumnInfo[]> {
  const result = await executeSql(conn, `
    SELECT
      c.column_name AS name,
      c.data_type || CASE WHEN c.character_maximum_length IS NOT NULL THEN '(' || c.character_maximum_length || ')' ELSE '' END AS type,
      c.is_nullable = 'YES' AS nullable,
      c.column_default AS default_value,
      COALESCE(
        (SELECT true FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
         WHERE tc.table_schema = '${schema}' AND tc.table_name = '${table}'
           AND tc.constraint_type = 'PRIMARY KEY' AND kcu.column_name = c.column_name),
        false
      ) AS is_primary_key,
      COALESCE(
        (SELECT true FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
         WHERE tc.table_schema = '${schema}' AND tc.table_name = '${table}'
           AND tc.constraint_type = 'FOREIGN KEY' AND kcu.column_name = c.column_name),
        false
      ) AS is_foreign_key,
      col_description(('"${schema}"."${table}"')::regclass, c.ordinal_position) AS comment
    FROM information_schema.columns c
    WHERE c.table_schema = '${schema}' AND c.table_name = '${table}'
    ORDER BY c.ordinal_position
  `)
  return result.rows.map((r) => ({
    name: r.name as string,
    type: r.type as string,
    nullable: r.nullable as boolean,
    defaultValue: r.default_value as string | null,
    isPrimaryKey: r.is_primary_key as boolean,
    isForeignKey: r.is_foreign_key as boolean,
    comment: r.comment as string | null,
  }))
}

/**
 * 获取表索引
 */
export interface IndexInfo {
  name: string
  columns: string
  unique: boolean
  definition: string
}

export async function fetchIndexes(conn: Connection, table: string, schema = 'public'): Promise<IndexInfo[]> {
  const result = await executeSql(conn, `
    SELECT
      i.relname AS name,
      pg_get_indexdef(i.oid) AS definition,
      ix.indisunique AS is_unique,
      array_to_string(ARRAY(
        SELECT a.attname FROM pg_attribute a WHERE a.attrelid = i.oid ORDER BY a.attnum
      ), ', ') AS columns
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = '${schema}' AND t.relname = '${table}'
    ORDER BY i.relname
  `)
  return result.rows.map((r) => ({
    name: r.name as string,
    columns: r.columns as string,
    unique: r.is_unique as boolean,
    definition: r.definition as string,
  }))
}

/**
 * 获取表 DDL（近似）
 */
export async function fetchDDL(conn: Connection, table: string, schema = 'public'): Promise<string> {
  const cols = await fetchColumns(conn, table, schema)
  const lines = cols.map((c) => {
    let line = `  "${c.name}" ${c.type}`
    if (!c.nullable) line += ' NOT NULL'
    if (c.defaultValue) line += ` DEFAULT ${c.defaultValue}`
    return line
  })

  // 获取主键
  const pkResult = await executeSql(conn, `
    SELECT array_to_string(array_agg(kcu.column_name ORDER BY kcu.ordinal_position), ', ') AS pk_cols
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
    WHERE tc.table_schema = '${schema}' AND tc.table_name = '${table}' AND tc.constraint_type = 'PRIMARY KEY'
  `)
  const pkCols = pkResult.rows[0]?.pk_cols as string
  if (pkCols) {
    lines.push(`  PRIMARY KEY (${pkCols})`)
  }

  return schema === 'public'
    ? `CREATE TABLE "${table}" (\n${lines.join(',\n')}\n);`
    : `CREATE TABLE "${schema}"."${table}" (\n${lines.join(',\n')}\n);`
}

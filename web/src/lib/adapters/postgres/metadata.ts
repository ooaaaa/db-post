/**
 * PostgreSQL 元数据查询
 * 从 lib/postgres/metadata.ts 迁移，使用适配器统一类型
 */

import type { Connection, DbObject, ColumnInfo, IndexInfo, TriggerInfo } from '../types'
import { request } from '../../api/client'

// 后端原始响应
interface RawSQLResponse {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  duration: number
}

/** 构建连接参数 */
function buildConnectionParams(conn: Connection) {
  if (conn.dbType !== 'postgres') throw new Error('非 postgres 连接')
  return { host: conn.host, port: conn.port, database: conn.database, user: conn.user, password: conn.password }
}

/** 执行查询 */
async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/postgres/sql', { connection: buildConnectionParams(conn), sql })
}

/** 获取所有数据库对象 */
export async function fetchAllObjects(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const [tables, views, matViews, functions, procedures, triggers, sequences, types, extensions] = await Promise.all([
    fetchTables(conn, schema),
    fetchViews(conn, schema),
    fetchMaterializedViews(conn, schema),
    fetchFunctions(conn, schema),
    fetchProcedures(conn, schema),
    fetchTriggers(conn, schema),
    fetchSequences(conn, schema),
    fetchTypes(conn, schema),
    fetchExtensions(conn),
  ])
  return [...tables, ...views, ...matViews, ...functions, ...procedures, ...triggers, ...sequences, ...types, ...extensions]
}

export async function fetchTables(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT c.relname as name, obj_description(c.oid) as comment, GREATEST(c.reltuples::bigint, 0) as row_count
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}' AND c.relkind = 'r' AND c.relname NOT LIKE 'pg_%'
    ORDER BY c.relname
  `)
  return result.rows.map((r) => ({ type: 'table' as const, schema, name: r.name as string, comment: r.comment as string | undefined, rowCount: Number(r.row_count) || 0 }))
}

export async function fetchViews(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT c.relname as name, obj_description(c.oid) as comment
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}' AND c.relkind = 'v' AND c.relname NOT LIKE 'pg_%'
    ORDER BY c.relname
  `)
  return result.rows.map((r) => ({ type: 'view' as const, schema, name: r.name as string, comment: r.comment as string | undefined }))
}

export async function fetchMaterializedViews(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT c.relname as name, obj_description(c.oid) as comment, GREATEST(c.reltuples::bigint, 0) as row_count
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}' AND c.relkind = 'm'
    ORDER BY c.relname
  `)
  return result.rows.map((r) => ({ type: 'materialized_view' as const, schema, name: r.name as string, comment: r.comment as string | undefined, rowCount: Number(r.row_count) || 0 }))
}

export async function fetchFunctions(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT p.proname as name, pg_get_function_arguments(p.oid) as arguments,
      pg_get_function_result(p.oid) as return_type, l.lanname as language, obj_description(p.oid) as comment
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
    WHERE n.nspname = '${schema}' AND p.prokind = 'f'
    ORDER BY p.proname
  `)
  return result.rows.map((r) => ({ type: 'function' as const, schema, name: r.name as string, arguments: r.arguments as string, returnType: r.return_type as string, language: r.language as string, comment: r.comment as string | undefined }))
}

export async function fetchProcedures(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT p.proname as name, pg_get_function_arguments(p.oid) as arguments,
      l.lanname as language, obj_description(p.oid) as comment
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
    WHERE n.nspname = '${schema}' AND p.prokind = 'p'
    ORDER BY p.proname
  `)
  return result.rows.map((r) => ({ type: 'procedure' as const, schema, name: r.name as string, arguments: r.arguments as string, language: r.language as string, comment: r.comment as string | undefined }))
}

export async function fetchTriggers(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT t.tgname as name, c.relname as table_name,
      CASE WHEN t.tgtype & 2 = 2 THEN 'BEFORE' WHEN t.tgtype & 64 = 64 THEN 'INSTEAD OF' ELSE 'AFTER' END as timing,
      CASE WHEN t.tgtype & 4 = 4 THEN 'INSERT' WHEN t.tgtype & 8 = 8 THEN 'DELETE' WHEN t.tgtype & 16 = 16 THEN 'UPDATE' ELSE 'UNKNOWN' END as event,
      obj_description(t.oid, 'pg_trigger') as comment
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}' AND NOT t.tgisinternal
    ORDER BY t.tgname
  `)
  return result.rows.map((r) => ({ type: 'trigger' as const, schema, name: r.name as string, tableName: r.table_name as string, event: `${r.timing} ${r.event}`, comment: r.comment as string | undefined }))
}

export async function fetchSequences(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT c.relname as name, obj_description(c.oid) as comment
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}' AND c.relkind = 'S'
    ORDER BY c.relname
  `)
  return result.rows.map((r) => ({ type: 'sequence' as const, schema, name: r.name as string, comment: r.comment as string | undefined }))
}

export async function fetchTypes(conn: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT t.typname as name, t.typcategory as category, obj_description(t.oid) as comment
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = '${schema}' AND t.typtype IN ('e', 'c', 'd') AND t.typname NOT LIKE '_%'
    ORDER BY t.typname
  `)
  return result.rows.map((r) => ({ type: 'type' as const, schema, name: r.name as string, typeCategory: r.category as string, comment: r.comment as string | undefined }))
}

export async function fetchExtensions(conn: Connection): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT e.extname as name, e.extversion as version, obj_description(e.oid, 'pg_extension') as comment
    FROM pg_extension e WHERE e.extname != 'plpgsql' ORDER BY e.extname
  `)
  return result.rows.map((r) => ({ type: 'extension' as const, schema: 'public', name: r.name as string, comment: r.comment as string | undefined }))
}


/** 获取表字段详情 */
export async function fetchTableColumns(conn: Connection, tableName: string, schema = 'public'): Promise<ColumnInfo[]> {
  const result = await query(conn, `
    WITH pk_columns AS (
      SELECT kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = '${schema}' AND tc.table_name = '${tableName}' AND tc.constraint_type = 'PRIMARY KEY'
    ),
    fk_columns AS (
      SELECT kcu.column_name, ccu.table_name as foreign_table, ccu.column_name as foreign_column
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name = ccu.constraint_name
      WHERE tc.table_schema = '${schema}' AND tc.table_name = '${tableName}' AND tc.constraint_type = 'FOREIGN KEY'
    ),
    unique_columns AS (
      SELECT kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = '${schema}' AND tc.table_name = '${tableName}' AND tc.constraint_type = 'UNIQUE'
    ),
    indexed_columns AS (
      SELECT a.attname as column_name
      FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid JOIN pg_class ix ON ix.oid = i.indexrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey)
      WHERE n.nspname = '${schema}' AND t.relname = '${tableName}'
    )
    SELECT
      c.column_name as name,
      c.data_type || CASE WHEN c.character_maximum_length IS NOT NULL THEN '(' || c.character_maximum_length || ')' ELSE '' END as type,
      c.is_nullable = 'YES' as nullable,
      c.column_default as default_value,
      c.ordinal_position,
      col_description(
        (SELECT oid FROM pg_class WHERE relname = '${tableName}' AND relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = '${schema}')),
        c.ordinal_position
      ) as comment,
      EXISTS (SELECT 1 FROM pk_columns pk WHERE pk.column_name = c.column_name) as is_primary_key,
      fk.foreign_table, fk.foreign_column,
      EXISTS (SELECT 1 FROM unique_columns u WHERE u.column_name = c.column_name) as is_unique,
      EXISTS (SELECT 1 FROM indexed_columns idx WHERE idx.column_name = c.column_name) as has_index
    FROM information_schema.columns c
    LEFT JOIN fk_columns fk ON fk.column_name = c.column_name
    WHERE c.table_schema = '${schema}' AND c.table_name = '${tableName}'
    ORDER BY c.ordinal_position
  `)

  return result.rows.map((row) => ({
    name: row.name as string,
    type: row.type as string,
    nullable: row.nullable as boolean,
    defaultValue: row.default_value as string | null,
    isPrimaryKey: row.is_primary_key as boolean,
    isForeignKey: !!(row.foreign_table),
    foreignKeyRef: row.foreign_table ? { table: row.foreign_table as string, column: row.foreign_column as string } : undefined,
    isUnique: row.is_unique as boolean,
    hasIndex: row.has_index as boolean,
    comment: row.comment as string | null,
    ordinalPosition: row.ordinal_position as number,
  }))
}

/** 获取表索引 */
export async function fetchTableIndexes(conn: Connection, tableName: string, schema = 'public'): Promise<IndexInfo[]> {
  const result = await query(conn, `
    SELECT i.relname as name, pg_get_indexdef(i.oid) as definition, ix.indisunique as is_unique,
      ix.indisprimary as is_primary, am.amname as type,
      array_to_string(ARRAY(SELECT a.attname FROM pg_attribute a WHERE a.attrelid = i.oid ORDER BY a.attnum), ', ') as columns
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace JOIN pg_am am ON am.oid = i.relam
    WHERE n.nspname = '${schema}' AND t.relname = '${tableName}'
    ORDER BY i.relname
  `)

  return result.rows.map((row) => ({
    name: row.name as string,
    type: row.is_primary ? 'PRIMARY KEY' : row.is_unique ? 'UNIQUE' : row.type as string,
    columns: (row.columns as string).split(', '),
    definition: row.definition as string,
    isUnique: row.is_unique as boolean,
  }))
}

/** 获取触发器详情 */
export async function fetchTriggerDetails(conn: Connection, triggerName: string, schema = 'public'): Promise<TriggerInfo | null> {
  const result = await query(conn, `
    SELECT t.tgname as name, c.relname as table_name,
      CASE WHEN t.tgtype & 2 = 2 THEN 'BEFORE' WHEN t.tgtype & 64 = 64 THEN 'INSTEAD OF' ELSE 'AFTER' END as timing,
      CASE WHEN t.tgtype & 4 = 4 THEN 'INSERT' WHEN t.tgtype & 8 = 8 THEN 'DELETE' WHEN t.tgtype & 16 = 16 THEN 'UPDATE' ELSE 'UNKNOWN' END as event,
      pg_get_triggerdef(t.oid) as definition
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}' AND t.tgname = '${triggerName}' AND NOT t.tgisinternal
  `)
  if (result.rows.length === 0) return null
  const row = result.rows[0]
  return { name: row.name as string, tableName: row.table_name as string, event: row.event as string, timing: row.timing as string, definition: row.definition as string }
}

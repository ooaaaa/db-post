/**
 * 数据库元数据查询 API
 */

import { request } from '../api/client'
import type { Connection } from '../store'
import type { DbObject, ColumnInfo, IndexInfo, TriggerInfo } from './object-types'

// SQL 响应类型
interface SQLResponse {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  duration: number
}

// 构建连接参数
function buildConnectionParams(connection: Connection) {
  return {
    host: connection.host,
    port: connection.port,
    database: connection.database,
    user: connection.user,
    password: connection.password,
  }
}

// 执行 SQL
async function query(connection: Connection, sql: string): Promise<SQLResponse> {
  return request<SQLResponse>('api/postgres/sql', {
    connection: buildConnectionParams(connection),
    sql,
  })
}

/**
 * 获取所有数据库对象
 */
export async function fetchAllObjects(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const objects: DbObject[] = []

  // 并行查询所有对象类型
  const [tables, views, matViews, functions, procedures, triggers, sequences, types, extensions] = await Promise.all([
    fetchTables(connection, schema),
    fetchViews(connection, schema),
    fetchMaterializedViews(connection, schema),
    fetchFunctions(connection, schema),
    fetchProcedures(connection, schema),
    fetchTriggers(connection, schema),
    fetchSequences(connection, schema),
    fetchTypes(connection, schema),
    fetchExtensions(connection),
  ])

  objects.push(...tables, ...views, ...matViews, ...functions, ...procedures, ...triggers, ...sequences, ...types, ...extensions)

  return objects
}

/**
 * 获取表列表
 */
export async function fetchTables(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      c.relname as name,
      obj_description(c.oid) as comment,
      GREATEST(c.reltuples::bigint, 0) as row_count
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}'
      AND c.relkind = 'r'
      AND c.relname NOT LIKE 'pg_%'
    ORDER BY c.relname
  `)

  return result.rows.map((row) => ({
    type: 'table' as const,
    schema,
    name: row.name as string,
    comment: row.comment as string | undefined,
    rowCount: Number(row.row_count) || 0,
  }))
}

/**
 * 获取视图列表
 */
export async function fetchViews(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      c.relname as name,
      obj_description(c.oid) as comment
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}'
      AND c.relkind = 'v'
      AND c.relname NOT LIKE 'pg_%'
    ORDER BY c.relname
  `)

  return result.rows.map((row) => ({
    type: 'view' as const,
    schema,
    name: row.name as string,
    comment: row.comment as string | undefined,
  }))
}

/**
 * 获取物化视图列表
 */
export async function fetchMaterializedViews(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      c.relname as name,
      obj_description(c.oid) as comment,
      GREATEST(c.reltuples::bigint, 0) as row_count
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}'
      AND c.relkind = 'm'
    ORDER BY c.relname
  `)

  return result.rows.map((row) => ({
    type: 'materialized_view' as const,
    schema,
    name: row.name as string,
    comment: row.comment as string | undefined,
    rowCount: Number(row.row_count) || 0,
  }))
}

/**
 * 获取函数列表
 */
export async function fetchFunctions(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      p.proname as name,
      pg_get_function_arguments(p.oid) as arguments,
      pg_get_function_result(p.oid) as return_type,
      l.lanname as language,
      obj_description(p.oid) as comment
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_language l ON l.oid = p.prolang
    WHERE n.nspname = '${schema}'
      AND p.prokind = 'f'
    ORDER BY p.proname
  `)

  return result.rows.map((row) => ({
    type: 'function' as const,
    schema,
    name: row.name as string,
    arguments: row.arguments as string,
    returnType: row.return_type as string,
    language: row.language as string,
    comment: row.comment as string | undefined,
  }))
}

/**
 * 获取存储过程列表
 */
export async function fetchProcedures(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      p.proname as name,
      pg_get_function_arguments(p.oid) as arguments,
      l.lanname as language,
      obj_description(p.oid) as comment
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_language l ON l.oid = p.prolang
    WHERE n.nspname = '${schema}'
      AND p.prokind = 'p'
    ORDER BY p.proname
  `)

  return result.rows.map((row) => ({
    type: 'procedure' as const,
    schema,
    name: row.name as string,
    arguments: row.arguments as string,
    language: row.language as string,
    comment: row.comment as string | undefined,
  }))
}

/**
 * 获取触发器列表
 */
export async function fetchTriggers(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      t.tgname as name,
      c.relname as table_name,
      CASE 
        WHEN t.tgtype & 2 = 2 THEN 'BEFORE'
        WHEN t.tgtype & 64 = 64 THEN 'INSTEAD OF'
        ELSE 'AFTER'
      END as timing,
      CASE 
        WHEN t.tgtype & 4 = 4 THEN 'INSERT'
        WHEN t.tgtype & 8 = 8 THEN 'DELETE'
        WHEN t.tgtype & 16 = 16 THEN 'UPDATE'
        ELSE 'UNKNOWN'
      END as event,
      obj_description(t.oid, 'pg_trigger') as comment
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}'
      AND NOT t.tgisinternal
    ORDER BY t.tgname
  `)

  return result.rows.map((row) => ({
    type: 'trigger' as const,
    schema,
    name: row.name as string,
    tableName: row.table_name as string,
    event: `${row.timing} ${row.event}`,
    comment: row.comment as string | undefined,
  }))
}

/**
 * 获取序列列表
 */
export async function fetchSequences(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      c.relname as name,
      obj_description(c.oid) as comment
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}'
      AND c.relkind = 'S'
    ORDER BY c.relname
  `)

  return result.rows.map((row) => ({
    type: 'sequence' as const,
    schema,
    name: row.name as string,
    comment: row.comment as string | undefined,
  }))
}

/**
 * 获取自定义类型列表
 */
export async function fetchTypes(connection: Connection, schema = 'public'): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      t.typname as name,
      t.typcategory as category,
      obj_description(t.oid) as comment
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = '${schema}'
      AND t.typtype IN ('e', 'c', 'd')  -- enum, composite, domain
      AND t.typname NOT LIKE '_%'
    ORDER BY t.typname
  `)

  return result.rows.map((row) => ({
    type: 'type' as const,
    schema,
    name: row.name as string,
    typeCategory: row.category as string,
    comment: row.comment as string | undefined,
  }))
}

/**
 * 获取扩展列表
 */
export async function fetchExtensions(connection: Connection): Promise<DbObject[]> {
  const result = await query(connection, `
    SELECT 
      e.extname as name,
      e.extversion as version,
      obj_description(e.oid, 'pg_extension') as comment
    FROM pg_extension e
    WHERE e.extname != 'plpgsql'
    ORDER BY e.extname
  `)

  return result.rows.map((row) => ({
    type: 'extension' as const,
    schema: 'public',
    name: row.name as string,
    comment: row.comment as string | undefined,
  }))
}

/**
 * 获取表字段详情
 */
export async function fetchTableColumns(connection: Connection, tableName: string, schema = 'public'): Promise<ColumnInfo[]> {
  const result = await query(connection, `
    WITH pk_columns AS (
      SELECT kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu 
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = '${schema}' 
        AND tc.table_name = '${tableName}'
        AND tc.constraint_type = 'PRIMARY KEY'
    ),
    fk_columns AS (
      SELECT 
        kcu.column_name,
        ccu.table_name as foreign_table,
        ccu.column_name as foreign_column
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu 
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu 
        ON tc.constraint_name = ccu.constraint_name
      WHERE tc.table_schema = '${schema}' 
        AND tc.table_name = '${tableName}'
        AND tc.constraint_type = 'FOREIGN KEY'
    ),
    unique_columns AS (
      SELECT kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu 
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = '${schema}' 
        AND tc.table_name = '${tableName}'
        AND tc.constraint_type = 'UNIQUE'
    ),
    indexed_columns AS (
      SELECT a.attname as column_name
      FROM pg_index i
      JOIN pg_class t ON t.oid = i.indrelid
      JOIN pg_class ix ON ix.oid = i.indexrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey)
      WHERE n.nspname = '${schema}' AND t.relname = '${tableName}'
    )
    SELECT 
      c.column_name as name,
      c.data_type || CASE 
        WHEN c.character_maximum_length IS NOT NULL 
        THEN '(' || c.character_maximum_length || ')' 
        ELSE '' 
      END as type,
      c.is_nullable = 'YES' as nullable,
      c.column_default as default_value,
      c.ordinal_position,
      col_description(
        (SELECT oid FROM pg_class WHERE relname = '${tableName}' AND relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = '${schema}')),
        c.ordinal_position
      ) as comment,
      EXISTS (SELECT 1 FROM pk_columns pk WHERE pk.column_name = c.column_name) as is_primary_key,
      fk.foreign_table,
      fk.foreign_column,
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
    foreignKeyRef: row.foreign_table ? {
      table: row.foreign_table as string,
      column: row.foreign_column as string,
    } : undefined,
    isUnique: row.is_unique as boolean,
    hasIndex: row.has_index as boolean,
    comment: row.comment as string | null,
    ordinalPosition: row.ordinal_position as number,
  }))
}

/**
 * 获取表索引
 */
export async function fetchTableIndexes(connection: Connection, tableName: string, schema = 'public'): Promise<IndexInfo[]> {
  const result = await query(connection, `
    SELECT 
      i.relname as name,
      pg_get_indexdef(i.oid) as definition,
      ix.indisunique as is_unique,
      ix.indisprimary as is_primary,
      am.amname as type,
      array_to_string(ARRAY(
        SELECT a.attname 
        FROM pg_attribute a 
        WHERE a.attrelid = i.oid 
        ORDER BY a.attnum
      ), ', ') as columns
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_am am ON am.oid = i.relam
    WHERE n.nspname = '${schema}' AND t.relname = '${tableName}'
    ORDER BY i.relname
  `)

  return result.rows.map((row) => ({
    name: row.name as string,
    type: row.is_primary ? 'PRIMARY KEY' : row.is_unique ? 'UNIQUE' : row.type as IndexInfo['type'],
    columns: (row.columns as string).split(', '),
    definition: row.definition as string,
    isUnique: row.is_unique as boolean,
  }))
}

/**
 * 获取触发器详情
 */
export async function fetchTriggerDetails(connection: Connection, triggerName: string, schema = 'public'): Promise<TriggerInfo | null> {
  const result = await query(connection, `
    SELECT 
      t.tgname as name,
      c.relname as table_name,
      CASE 
        WHEN t.tgtype & 2 = 2 THEN 'BEFORE'
        WHEN t.tgtype & 64 = 64 THEN 'INSTEAD OF'
        ELSE 'AFTER'
      END as timing,
      CASE 
        WHEN t.tgtype & 4 = 4 THEN 'INSERT'
        WHEN t.tgtype & 8 = 8 THEN 'DELETE'
        WHEN t.tgtype & 16 = 16 THEN 'UPDATE'
        ELSE 'UNKNOWN'
      END as event,
      pg_get_triggerdef(t.oid) as definition
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = '${schema}'
      AND t.tgname = '${triggerName}'
      AND NOT t.tgisinternal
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

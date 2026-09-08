/**
 * SQL Server 元数据查询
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
  if (conn.dbType !== 'mssql') throw new Error('非 mssql 连接')
  return { host: conn.host, port: conn.port, database: conn.database, user: conn.user, password: conn.password, encrypt: conn.encrypt, trustServerCertificate: conn.trustServerCertificate, instanceName: conn.instanceName }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/mssql/sql', { connection: buildConnectionParams(conn), sql })
}

export async function fetchAllObjects(conn: Connection, schema = 'dbo'): Promise<DbObject[]> {
  const [tables, views, functions, procedures, triggers, sequences] = await Promise.all([
    fetchTables(conn, schema),
    fetchViews(conn, schema),
    fetchFunctions(conn, schema),
    fetchProcedures(conn, schema),
    fetchTriggers(conn, schema),
    fetchSequences(conn, schema),
  ])
  return [...tables, ...views, ...functions, ...procedures, ...triggers, ...sequences]
}

export async function fetchTables(conn: Connection, schema = 'dbo'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT t.name, ep.value as comment,
      SUM(p.rows) as row_count
    FROM sys.tables t
    JOIN sys.schemas s ON s.schema_id = t.schema_id
    LEFT JOIN sys.extended_properties ep ON ep.major_id = t.object_id AND ep.minor_id = 0 AND ep.name = 'MS_Description'
    LEFT JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
    WHERE s.name = '${schema}'
    GROUP BY t.name, ep.value
    ORDER BY t.name
  `)
  return result.rows.map((r) => ({ type: 'table' as const, schema, name: r.name as string, comment: r.comment as string | undefined, rowCount: Number(r.row_count) || 0 }))
}

export async function fetchViews(conn: Connection, schema = 'dbo'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT v.name, ep.value as comment
    FROM sys.views v
    JOIN sys.schemas s ON s.schema_id = v.schema_id
    LEFT JOIN sys.extended_properties ep ON ep.major_id = v.object_id AND ep.minor_id = 0 AND ep.name = 'MS_Description'
    WHERE s.name = '${schema}'
    ORDER BY v.name
  `)
  return result.rows.map((r) => ({ type: 'view' as const, schema, name: r.name as string, comment: r.comment as string | undefined }))
}

export async function fetchFunctions(conn: Connection, schema = 'dbo'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT o.name, o.type_desc as return_type
    FROM sys.objects o
    JOIN sys.schemas s ON s.schema_id = o.schema_id
    WHERE s.name = '${schema}' AND o.type IN ('FN', 'IF', 'TF')
    ORDER BY o.name
  `)
  return result.rows.map((r) => ({ type: 'function' as const, schema, name: r.name as string, returnType: r.return_type as string }))
}

export async function fetchProcedures(conn: Connection, schema = 'dbo'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT p.name
    FROM sys.procedures p
    JOIN sys.schemas s ON s.schema_id = p.schema_id
    WHERE s.name = '${schema}'
    ORDER BY p.name
  `)
  return result.rows.map((r) => ({ type: 'procedure' as const, schema, name: r.name as string }))
}

export async function fetchTriggers(conn: Connection, schema = 'dbo'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT tr.name, OBJECT_NAME(tr.parent_id) as table_name,
      CASE WHEN tr.is_instead_of_trigger = 1 THEN 'INSTEAD OF' ELSE 'AFTER' END as timing
    FROM sys.triggers tr
    JOIN sys.tables t ON t.object_id = tr.parent_id
    JOIN sys.schemas s ON s.schema_id = t.schema_id
    WHERE s.name = '${schema}'
    ORDER BY tr.name
  `)
  return result.rows.map((r) => ({ type: 'trigger' as const, schema, name: r.name as string, tableName: r.table_name as string, event: r.timing as string }))
}

export async function fetchSequences(conn: Connection, schema = 'dbo'): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT seq.name
    FROM sys.sequences seq
    JOIN sys.schemas s ON s.schema_id = seq.schema_id
    WHERE s.name = '${schema}'
    ORDER BY seq.name
  `)
  return result.rows.map((r) => ({ type: 'sequence' as const, schema, name: r.name as string }))
}

export async function fetchTableColumns(conn: Connection, tableName: string, schema = 'dbo'): Promise<ColumnInfo[]> {
  const result = await query(conn, `
    SELECT
      c.name,
      TYPE_NAME(c.user_type_id) + CASE
        WHEN TYPE_NAME(c.user_type_id) IN ('varchar','nvarchar','char','nchar') THEN '(' + CASE WHEN c.max_length = -1 THEN 'MAX' ELSE CAST(c.max_length AS VARCHAR) END + ')'
        WHEN TYPE_NAME(c.user_type_id) IN ('decimal','numeric') THEN '(' + CAST(c.precision AS VARCHAR) + ',' + CAST(c.scale AS VARCHAR) + ')'
        ELSE ''
      END as type,
      c.is_nullable as nullable,
      dc.definition as default_value,
      c.column_id as ordinal_position,
      ep.value as comment,
      CASE WHEN pk.column_id IS NOT NULL THEN 1 ELSE 0 END as is_primary_key,
      CASE WHEN fk.parent_column_id IS NOT NULL THEN 1 ELSE 0 END as is_foreign_key,
      ref_t.name as foreign_table,
      ref_c.name as foreign_column,
      CASE WHEN uc.column_id IS NOT NULL THEN 1 ELSE 0 END as is_unique,
      CASE WHEN ic.column_id IS NOT NULL THEN 1 ELSE 0 END as has_index
    FROM sys.columns c
    JOIN sys.tables t ON t.object_id = c.object_id
    JOIN sys.schemas s ON s.schema_id = t.schema_id
    LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id
    LEFT JOIN sys.extended_properties ep ON ep.major_id = c.object_id AND ep.minor_id = c.column_id AND ep.name = 'MS_Description'
    LEFT JOIN (
      SELECT ic.column_id, ic.object_id FROM sys.index_columns ic
      JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id AND i.is_primary_key = 1
    ) pk ON pk.object_id = c.object_id AND pk.column_id = c.column_id
    LEFT JOIN sys.foreign_key_columns fk ON fk.parent_object_id = c.object_id AND fk.parent_column_id = c.column_id
    LEFT JOIN sys.tables ref_t ON ref_t.object_id = fk.referenced_object_id
    LEFT JOIN sys.columns ref_c ON ref_c.object_id = fk.referenced_object_id AND ref_c.column_id = fk.referenced_column_id
    LEFT JOIN (
      SELECT ic.column_id, ic.object_id FROM sys.index_columns ic
      JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id AND i.is_unique_constraint = 1
    ) uc ON uc.object_id = c.object_id AND uc.column_id = c.column_id
    LEFT JOIN sys.index_columns ic ON ic.object_id = c.object_id AND ic.column_id = c.column_id
    WHERE s.name = '${schema}' AND t.name = '${tableName}'
    ORDER BY c.column_id
  `)

  return result.rows.map((row) => ({
    name: row.name as string,
    type: row.type as string,
    nullable: Boolean(row.nullable),
    defaultValue: row.default_value as string | null,
    isPrimaryKey: Boolean(row.is_primary_key),
    isForeignKey: Boolean(row.is_foreign_key),
    foreignKeyRef: row.foreign_table ? { table: row.foreign_table as string, column: row.foreign_column as string } : undefined,
    isUnique: Boolean(row.is_unique),
    hasIndex: Boolean(row.has_index),
    comment: row.comment as string | null,
    ordinalPosition: row.ordinal_position as number,
  }))
}

export async function fetchTableIndexes(conn: Connection, tableName: string, schema = 'dbo'): Promise<IndexInfo[]> {
  const result = await query(conn, `
    SELECT i.name, i.type_desc as type, i.is_unique, i.is_primary_key,
      STRING_AGG(c.name, ', ') WITHIN GROUP (ORDER BY ic.key_ordinal) as columns
    FROM sys.indexes i
    JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
    JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
    JOIN sys.tables t ON t.object_id = i.object_id
    JOIN sys.schemas s ON s.schema_id = t.schema_id
    WHERE s.name = '${schema}' AND t.name = '${tableName}' AND i.name IS NOT NULL
    GROUP BY i.name, i.type_desc, i.is_unique, i.is_primary_key
    ORDER BY i.name
  `)

  return result.rows.map((row) => ({
    name: row.name as string,
    type: row.is_primary_key ? 'PRIMARY KEY' : row.is_unique ? 'UNIQUE' : row.type as string,
    columns: (row.columns as string).split(', '),
    definition: `${row.type} (${row.columns})`,
    isUnique: Boolean(row.is_unique),
  }))
}

export async function fetchTriggerDetails(conn: Connection, triggerName: string, schema = 'dbo'): Promise<TriggerInfo | null> {
  const result = await query(conn, `
    SELECT tr.name, OBJECT_NAME(tr.parent_id) as table_name,
      CASE WHEN tr.is_instead_of_trigger = 1 THEN 'INSTEAD OF' ELSE 'AFTER' END as timing,
      OBJECT_DEFINITION(tr.object_id) as definition
    FROM sys.triggers tr
    JOIN sys.tables t ON t.object_id = tr.parent_id
    JOIN sys.schemas s ON s.schema_id = t.schema_id
    WHERE s.name = '${schema}' AND tr.name = '${triggerName}'
  `)
  if (result.rows.length === 0) return null
  const row = result.rows[0]
  return { name: row.name as string, tableName: row.table_name as string, event: '', timing: row.timing as string, definition: row.definition as string }
}

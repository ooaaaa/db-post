/**
 * Oracle 元数据查询
 * 使用 USER_* / ALL_* 数据字典视图
 */

import type { Connection, OracleConnection, DbObject, ColumnInfo, IndexInfo, TriggerInfo } from '../types'
import { request } from '../../api/client'

interface RawSQLResponse {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  duration: number
}

function buildConnectionParams(conn: Connection) {
  if (conn.dbType !== 'oracle') throw new Error('非 oracle 连接')
  return { host: conn.host, port: conn.port, user: conn.user, password: conn.password, sid: conn.sid, serviceName: conn.serviceName, connectString: conn.connectString }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/oracle/sql', { connection: buildConnectionParams(conn), sql })
}

export async function fetchAllObjects(conn: Connection, schema?: string): Promise<DbObject[]> {
  const oraConn = conn as OracleConnection
  const owner = schema ?? oraConn.user?.toUpperCase() ?? ''
  const [tables, views, matViews, functions, procedures, triggers, sequences, types] = await Promise.all([
    fetchTables(conn, owner),
    fetchViews(conn, owner),
    fetchMaterializedViews(conn, owner),
    fetchFunctions(conn, owner),
    fetchProcedures(conn, owner),
    fetchTriggers(conn, owner),
    fetchSequences(conn, owner),
    fetchTypes(conn, owner),
  ])
  return [...tables, ...views, ...matViews, ...functions, ...procedures, ...triggers, ...sequences, ...types]
}

export async function fetchTables(conn: Connection, owner: string): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT t.TABLE_NAME as name, c.COMMENTS as comment, t.NUM_ROWS as row_count
    FROM ALL_TABLES t
    LEFT JOIN ALL_TAB_COMMENTS c ON c.OWNER = t.OWNER AND c.TABLE_NAME = t.TABLE_NAME
    WHERE t.OWNER = '${owner}'
    ORDER BY t.TABLE_NAME
  `)
  return result.rows.map((r) => ({ type: 'table' as const, schema: owner, name: r.NAME as string, comment: r.COMMENT as string | undefined, rowCount: Number(r.ROW_COUNT) || 0 }))
}

export async function fetchViews(conn: Connection, owner: string): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT v.VIEW_NAME as name, c.COMMENTS as comment
    FROM ALL_VIEWS v
    LEFT JOIN ALL_TAB_COMMENTS c ON c.OWNER = v.OWNER AND c.TABLE_NAME = v.VIEW_NAME
    WHERE v.OWNER = '${owner}'
    ORDER BY v.VIEW_NAME
  `)
  return result.rows.map((r) => ({ type: 'view' as const, schema: owner, name: r.NAME as string, comment: r.COMMENT as string | undefined }))
}

export async function fetchMaterializedViews(conn: Connection, owner: string): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT MVIEW_NAME as name FROM ALL_MVIEWS WHERE OWNER = '${owner}' ORDER BY MVIEW_NAME
  `)
  return result.rows.map((r) => ({ type: 'materialized_view' as const, schema: owner, name: r.NAME as string }))
}

export async function fetchFunctions(conn: Connection, owner: string): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT OBJECT_NAME as name FROM ALL_PROCEDURES
    WHERE OWNER = '${owner}' AND OBJECT_TYPE = 'FUNCTION' AND PROCEDURE_NAME IS NULL
    ORDER BY OBJECT_NAME
  `)
  return result.rows.map((r) => ({ type: 'function' as const, schema: owner, name: r.NAME as string }))
}

export async function fetchProcedures(conn: Connection, owner: string): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT OBJECT_NAME as name FROM ALL_PROCEDURES
    WHERE OWNER = '${owner}' AND OBJECT_TYPE = 'PROCEDURE' AND PROCEDURE_NAME IS NULL
    ORDER BY OBJECT_NAME
  `)
  return result.rows.map((r) => ({ type: 'procedure' as const, schema: owner, name: r.NAME as string }))
}

export async function fetchTriggers(conn: Connection, owner: string): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT TRIGGER_NAME as name, TABLE_NAME as table_name, TRIGGERING_EVENT as event, TRIGGER_TYPE as timing
    FROM ALL_TRIGGERS
    WHERE OWNER = '${owner}'
    ORDER BY TRIGGER_NAME
  `)
  return result.rows.map((r) => ({ type: 'trigger' as const, schema: owner, name: r.NAME as string, tableName: r.TABLE_NAME as string, event: `${r.TIMING} ${r.EVENT}` }))
}

export async function fetchSequences(conn: Connection, owner: string): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT SEQUENCE_NAME as name FROM ALL_SEQUENCES WHERE SEQUENCE_OWNER = '${owner}' ORDER BY SEQUENCE_NAME
  `)
  return result.rows.map((r) => ({ type: 'sequence' as const, schema: owner, name: r.NAME as string }))
}

export async function fetchTypes(conn: Connection, owner: string): Promise<DbObject[]> {
  const result = await query(conn, `
    SELECT TYPE_NAME as name, TYPECODE as category FROM ALL_TYPES WHERE OWNER = '${owner}' ORDER BY TYPE_NAME
  `)
  return result.rows.map((r) => ({ type: 'type' as const, schema: owner, name: r.NAME as string, typeCategory: r.CATEGORY as string }))
}

export async function fetchTableColumns(conn: Connection, tableName: string, owner?: string): Promise<ColumnInfo[]> {
  const oraConn = conn as OracleConnection
  const schema = owner ?? oraConn.user?.toUpperCase() ?? ''
  const result = await query(conn, `
    SELECT
      c.COLUMN_NAME as name,
      c.DATA_TYPE || CASE
        WHEN c.DATA_TYPE IN ('VARCHAR2','NVARCHAR2','CHAR','NCHAR','RAW') THEN '(' || c.DATA_LENGTH || ')'
        WHEN c.DATA_TYPE = 'NUMBER' AND c.DATA_PRECISION IS NOT NULL THEN '(' || c.DATA_PRECISION || ',' || c.DATA_SCALE || ')'
        ELSE ''
      END as type,
      CASE WHEN c.NULLABLE = 'Y' THEN 1 ELSE 0 END as nullable,
      c.DATA_DEFAULT as default_value,
      c.COLUMN_ID as ordinal_position,
      cc.COMMENTS as comment
    FROM ALL_TAB_COLUMNS c
    LEFT JOIN ALL_COL_COMMENTS cc ON cc.OWNER = c.OWNER AND cc.TABLE_NAME = c.TABLE_NAME AND cc.COLUMN_NAME = c.COLUMN_NAME
    WHERE c.OWNER = '${schema}' AND c.TABLE_NAME = '${tableName}'
    ORDER BY c.COLUMN_ID
  `)

  // 获取主键列
  const pkResult = await query(conn, `
    SELECT cc.COLUMN_NAME FROM ALL_CONS_COLUMNS cc
    JOIN ALL_CONSTRAINTS c ON c.OWNER = cc.OWNER AND c.CONSTRAINT_NAME = cc.CONSTRAINT_NAME
    WHERE c.OWNER = '${schema}' AND c.TABLE_NAME = '${tableName}' AND c.CONSTRAINT_TYPE = 'P'
  `)
  const pkColumns = new Set(pkResult.rows.map((r) => r.COLUMN_NAME as string))

  return result.rows.map((row) => ({
    name: row.NAME as string,
    type: row.TYPE as string,
    nullable: Boolean(row.NULLABLE),
    defaultValue: row.DEFAULT_VALUE as string | null,
    isPrimaryKey: pkColumns.has(row.NAME as string),
    isForeignKey: false,
    isUnique: false,
    hasIndex: pkColumns.has(row.NAME as string),
    comment: row.COMMENT as string | null,
    ordinalPosition: row.ORDINAL_POSITION as number,
  }))
}

export async function fetchTableIndexes(conn: Connection, tableName: string, owner?: string): Promise<IndexInfo[]> {
  const oraConn = conn as OracleConnection
  const schema = owner ?? oraConn.user?.toUpperCase() ?? ''
  const result = await query(conn, `
    SELECT i.INDEX_NAME as name, i.INDEX_TYPE as type, i.UNIQUENESS,
      LISTAGG(ic.COLUMN_NAME, ', ') WITHIN GROUP (ORDER BY ic.COLUMN_POSITION) as columns
    FROM ALL_INDEXES i
    JOIN ALL_IND_COLUMNS ic ON ic.INDEX_OWNER = i.OWNER AND ic.INDEX_NAME = i.INDEX_NAME
    WHERE i.TABLE_OWNER = '${schema}' AND i.TABLE_NAME = '${tableName}'
    GROUP BY i.INDEX_NAME, i.INDEX_TYPE, i.UNIQUENESS
    ORDER BY i.INDEX_NAME
  `)

  return result.rows.map((row) => ({
    name: row.NAME as string,
    type: row.UNIQUENESS === 'UNIQUE' ? 'UNIQUE' : row.TYPE as string,
    columns: (row.COLUMNS as string).split(', '),
    definition: `${row.TYPE} (${row.COLUMNS})`,
    isUnique: row.UNIQUENESS === 'UNIQUE',
  }))
}

export async function fetchTriggerDetails(conn: Connection, triggerName: string, owner?: string): Promise<TriggerInfo | null> {
  const oraConn = conn as OracleConnection
  const schema = owner ?? oraConn.user?.toUpperCase() ?? ''
  const result = await query(conn, `
    SELECT TRIGGER_NAME as name, TABLE_NAME as table_name, TRIGGERING_EVENT as event,
      TRIGGER_TYPE as timing, TRIGGER_BODY as definition
    FROM ALL_TRIGGERS
    WHERE OWNER = '${schema}' AND TRIGGER_NAME = '${triggerName}'
  `)
  if (result.rows.length === 0) return null
  const row = result.rows[0]
  return { name: row.NAME as string, tableName: row.TABLE_NAME as string, event: row.EVENT as string, timing: row.TIMING as string, definition: row.DEFINITION as string }
}

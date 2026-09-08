/**
 * Oracle DatabaseAdapter 实现
 */

import type {
  DatabaseAdapter,
  Connection,
  OracleConnection,
  SqlResult,
  AdapterCapabilities,
  DbObject,
  ColumnInfo,
  IndexInfo,
} from '../types'
import { oracleDialect } from './dialect'
import { request } from '../../api/client'
import { getTypeColor as oracleGetTypeColor } from './type-colors'

interface RawSQLResponse {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  totalFetched: number
  truncated: boolean
  duration: number
  message?: string
}

function buildConnectionParams(conn: Connection) {
  if (conn.dbType !== 'oracle') throw new Error('Oracle adapter 收到了非 oracle 连接')
  return { host: conn.host, port: conn.port, user: conn.user, password: conn.password, sid: conn.sid, serviceName: conn.serviceName, connectString: conn.connectString }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/oracle/sql', { connection: buildConnectionParams(conn), sql })
}

function toSqlResult(raw: RawSQLResponse): SqlResult {
  return {
    columns: raw.columns.map((c) => ({ name: c.name, dataType: c.dataType })),
    rows: raw.rows,
    rowCount: raw.rowCount,
    duration: raw.duration,
    totalFetched: raw.totalFetched,
    truncated: raw.truncated,
    message: raw.message,
  }
}

export const oracleAdapter: DatabaseAdapter = {
  dbType: 'oracle',
  dialect: oracleDialect,

  async testConnection(conn: Connection): Promise<void> {
    await query(conn, oracleDialect.testSql)
  },

  async detectCapabilities(conn: Connection): Promise<AdapterCapabilities> {
    const oraConn = conn as OracleConnection
    const result = await query(conn, 'SELECT VERSION FROM V$INSTANCE')
    const versionStr = (result.rows[0]?.VERSION as string) || ''
    const versionMatch = versionStr.match(/^(\d+)/)
    const version = versionMatch ? parseInt(versionMatch[1], 10) : 19

    return {
      supportsSchema: true,
      defaultSchema: oraConn.user?.toUpperCase(),
      supportedObjectTypes: ['table', 'view', 'materialized_view', 'function', 'procedure', 'trigger', 'sequence', 'type'],
      version,
      versionString: versionStr,
    }
  },

  async executeSql(conn: Connection, sql: string): Promise<SqlResult> {
    const raw = await query(conn, sql)
    return toSqlResult(raw)
  },

  async fetchSchemas(conn: Connection): Promise<string[]> {
    const result = await query(conn, `
      SELECT USERNAME as name FROM ALL_USERS
      WHERE USERNAME NOT IN ('SYS', 'SYSTEM', 'XDB', 'OUTLN', 'DBSNMP')
      ORDER BY USERNAME
    `)
    return result.rows.map((r) => r.NAME as string)
  },

  async fetchAllObjects(conn: Connection, schema?: string): Promise<DbObject[]> {
    const { fetchAllObjects } = await import('./metadata')
    return fetchAllObjects(conn, schema)
  },

  async fetchColumns(conn: Connection, table: string, schema?: string): Promise<ColumnInfo[]> {
    const { fetchTableColumns } = await import('./metadata')
    return fetchTableColumns(conn, table, schema)
  },

  async fetchIndexes(conn: Connection, table: string, schema?: string): Promise<IndexInfo[]> {
    const { fetchTableIndexes } = await import('./metadata')
    return fetchTableIndexes(conn, table, schema)
  },

  async fetchDDL(conn: Connection, table: string, schema?: string): Promise<string> {
    const oraConn = conn as OracleConnection
    const owner = schema ?? oraConn.user?.toUpperCase() ?? ''
    const result = await query(conn, `SELECT DBMS_METADATA.GET_DDL('TABLE', '${table}', '${owner}') as ddl FROM DUAL`)
    return (result.rows[0]?.DDL as string) || ''
  },

  getTypeColor(type: string): string {
    return oracleGetTypeColor(type)
  },
}

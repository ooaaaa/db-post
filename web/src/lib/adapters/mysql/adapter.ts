/**
 * MySQL DatabaseAdapter 实现
 */

import type {
  DatabaseAdapter,
  Connection,
  SqlResult,
  AdapterCapabilities,
  DbObject,
  ColumnInfo,
  IndexInfo,
} from '../types'
import { mysqlDialect } from './dialect'
import { request } from '../../api/client'
import { getTypeColor as mysqlGetTypeColor } from './type-colors'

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
  if (conn.dbType !== 'mysql') throw new Error('MySQL adapter 收到了非 mysql 连接')
  return { host: conn.host, port: conn.port, database: conn.database, user: conn.user, password: conn.password, charset: conn.charset }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/mysql/sql', { connection: buildConnectionParams(conn), sql })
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

export const mysqlAdapter: DatabaseAdapter = {
  dbType: 'mysql',
  dialect: mysqlDialect,

  async testConnection(conn: Connection): Promise<void> {
    await query(conn, mysqlDialect.testSql)
  },

  async detectCapabilities(conn: Connection): Promise<AdapterCapabilities> {
    const result = await query(conn, 'SELECT VERSION() as version')
    const versionStr = (result.rows[0]?.version as string) || ''
    const versionMatch = versionStr.match(/^(\d+)/)
    const version = versionMatch ? parseInt(versionMatch[1], 10) : 8

    return {
      supportsSchema: false,
      supportedObjectTypes: ['table', 'view', 'function', 'procedure', 'trigger'],
      version,
      versionString: versionStr,
    }
  },

  async executeSql(conn: Connection, sql: string): Promise<SqlResult> {
    const raw = await query(conn, sql)
    return toSqlResult(raw)
  },

  async fetchSchemas(): Promise<string[]> {
    // MySQL 没有 schema 概念，返回空
    return []
  },

  async fetchAllObjects(conn: Connection): Promise<DbObject[]> {
    const { fetchAllObjects } = await import('./metadata')
    return fetchAllObjects(conn)
  },

  async fetchColumns(conn: Connection, table: string): Promise<ColumnInfo[]> {
    const { fetchTableColumns } = await import('./metadata')
    return fetchTableColumns(conn, table)
  },

  async fetchIndexes(conn: Connection, table: string): Promise<IndexInfo[]> {
    const { fetchTableIndexes } = await import('./metadata')
    return fetchTableIndexes(conn, table)
  },

  async fetchDDL(conn: Connection, table: string): Promise<string> {
    // MySQL 有原生 SHOW CREATE TABLE
    const result = await query(conn, `SHOW CREATE TABLE \`${table}\``)
    return (result.rows[0]?.['Create Table'] as string) || ''
  },

  getTypeColor(type: string): string {
    return mysqlGetTypeColor(type)
  },
}

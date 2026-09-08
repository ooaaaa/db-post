/**
 * SQLite DatabaseAdapter 实现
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
import { sqliteDialect } from './dialect'
import { request } from '../../api/client'
import { getTypeColor as sqliteGetTypeColor } from './type-colors'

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
  if (conn.dbType !== 'sqlite') throw new Error('SQLite adapter 收到了非 sqlite 连接')
  return { path: conn.path, mode: conn.mode }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/sqlite/sql', { connection: buildConnectionParams(conn), sql })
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

export const sqliteAdapter: DatabaseAdapter = {
  dbType: 'sqlite',
  dialect: sqliteDialect,

  async testConnection(conn: Connection): Promise<void> {
    await query(conn, sqliteDialect.testSql)
  },

  async detectCapabilities(conn: Connection): Promise<AdapterCapabilities> {
    const result = await query(conn, 'SELECT sqlite_version() as version')
    const versionStr = (result.rows[0]?.version as string) || ''
    const versionMatch = versionStr.match(/^(\d+)/)
    const version = versionMatch ? parseInt(versionMatch[1], 10) : 3

    return {
      supportsSchema: false,
      supportedObjectTypes: ['table', 'view', 'trigger'],
      version,
      versionString: versionStr,
    }
  },

  async executeSql(conn: Connection, sql: string): Promise<SqlResult> {
    const raw = await query(conn, sql)
    return toSqlResult(raw)
  },

  async fetchSchemas(): Promise<string[]> {
    // SQLite 没有 schema 概念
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
    // SQLite 的 DDL 直接存在 sqlite_master 中
    const result = await query(conn, `SELECT sql FROM sqlite_master WHERE type='table' AND name='${table}'`)
    return (result.rows[0]?.sql as string) || ''
  },

  getTypeColor(type: string): string {
    return sqliteGetTypeColor(type)
  },
}

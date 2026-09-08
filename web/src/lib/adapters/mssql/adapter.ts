/**
 * SQL Server DatabaseAdapter 实现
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
import { mssqlDialect } from './dialect'
import { request } from '../../api/client'
import { getTypeColor as mssqlGetTypeColor } from './type-colors'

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
  if (conn.dbType !== 'mssql') throw new Error('MSSQL adapter 收到了非 mssql 连接')
  return { host: conn.host, port: conn.port, database: conn.database, user: conn.user, password: conn.password, encrypt: conn.encrypt, trustServerCertificate: conn.trustServerCertificate, instanceName: conn.instanceName }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/mssql/sql', { connection: buildConnectionParams(conn), sql })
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

export const mssqlAdapter: DatabaseAdapter = {
  dbType: 'mssql',
  dialect: mssqlDialect,

  async testConnection(conn: Connection): Promise<void> {
    await query(conn, mssqlDialect.testSql)
  },

  async detectCapabilities(conn: Connection): Promise<AdapterCapabilities> {
    const result = await query(conn, 'SELECT @@VERSION as version')
    const versionStr = (result.rows[0]?.version as string) || ''
    // 提取年份版本号如 2019, 2022
    const yearMatch = versionStr.match(/SQL Server (\d+)/)
    const version = yearMatch ? parseInt(yearMatch[1], 10) : 2019

    return {
      supportsSchema: true,
      defaultSchema: 'dbo',
      supportedObjectTypes: ['table', 'view', 'function', 'procedure', 'trigger', 'sequence'],
      version,
      versionString: versionStr.split('\n')[0] ?? '',
    }
  },

  async executeSql(conn: Connection, sql: string): Promise<SqlResult> {
    const raw = await query(conn, sql)
    return toSqlResult(raw)
  },

  async fetchSchemas(conn: Connection): Promise<string[]> {
    const result = await query(conn, `
      SELECT name FROM sys.schemas
      WHERE name NOT IN ('guest', 'INFORMATION_SCHEMA', 'sys')
        AND name NOT LIKE 'db_%'
      ORDER BY name
    `)
    return result.rows.map((r) => r.name as string)
  },

  async fetchAllObjects(conn: Connection, schema = 'dbo'): Promise<DbObject[]> {
    const { fetchAllObjects } = await import('./metadata')
    return fetchAllObjects(conn, schema)
  },

  async fetchColumns(conn: Connection, table: string, schema = 'dbo'): Promise<ColumnInfo[]> {
    const { fetchTableColumns } = await import('./metadata')
    return fetchTableColumns(conn, table, schema)
  },

  async fetchIndexes(conn: Connection, table: string, schema = 'dbo'): Promise<IndexInfo[]> {
    const { fetchTableIndexes } = await import('./metadata')
    return fetchTableIndexes(conn, table, schema)
  },

  async fetchDDL(conn: Connection, table: string, schema = 'dbo'): Promise<string> {
    // SQL Server 没有简单的 SHOW CREATE TABLE，需要手动拼接
    const cols = await this.fetchColumns(conn, table, schema)
    const lines = cols.map((c) => {
      let line = `  ${mssqlDialect.quoteIdentifier(c.name)} ${c.type}`
      if (!c.nullable) line += ' NOT NULL'
      if (c.defaultValue) line += ` DEFAULT ${c.defaultValue}`
      return line
    })
    const pkCols = cols.filter((c) => c.isPrimaryKey).map((c) => mssqlDialect.quoteIdentifier(c.name))
    if (pkCols.length > 0) {
      lines.push(`  PRIMARY KEY (${pkCols.join(', ')})`)
    }
    return `CREATE TABLE [${schema}].[${table}] (\n${lines.join(',\n')}\n);`
  },

  getTypeColor(type: string): string {
    return mssqlGetTypeColor(type)
  },
}

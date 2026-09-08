/**
 * PostgreSQL DatabaseAdapter 实现
 * 包装现有 lib/postgres/ 模块，对外暴露统一接口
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
import { postgresDialect } from './dialect'
import { request } from '../../api/client'
import { getTypeColor as pgGetTypeColor } from './type-colors'

// 后端返回的原始响应格式
interface RawSQLResponse {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  command?: string
  totalFetched: number
  truncated: boolean
  duration: number
  message?: string
}

/** 构建连接参数（排除前端专用字段） */
function buildConnectionParams(conn: Connection) {
  if (conn.dbType !== 'postgres') {
    throw new Error('PostgreSQL adapter 收到了非 postgres 连接')
  }
  return {
    host: conn.host,
    port: conn.port,
    database: conn.database,
    user: conn.user,
    password: conn.password,
  }
}

/** 执行 SQL（底层） */
async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/postgres/sql', {
    connection: buildConnectionParams(conn),
    sql,
  })
}

/** 将后端原始响应转为统一 SqlResult */
function toSqlResult(raw: RawSQLResponse): SqlResult {
  return {
    columns: raw.columns,
    rows: raw.rows,
    rowCount: raw.rowCount,
    command: raw.command,
    duration: raw.duration,
    totalFetched: raw.totalFetched,
    truncated: raw.truncated,
    message: raw.message,
  }
}

export const postgresAdapter: DatabaseAdapter = {
  dbType: 'postgres',
  dialect: postgresDialect,

  async testConnection(conn: Connection): Promise<void> {
    await query(conn, postgresDialect.testSql)
  },

  async detectCapabilities(conn: Connection): Promise<AdapterCapabilities> {
    const [versionResult] = await Promise.all([
      query(conn, 'SHOW server_version_num'),
      query(conn, 'SELECT extname FROM pg_extension ORDER BY extname'),
    ])

    const versionNum = Number(versionResult.rows[0]?.server_version_num ?? 0)
    const version = Math.floor(versionNum / 10000)

    const supportedObjectTypes: AdapterCapabilities['supportedObjectTypes'] = [
      'table', 'view', 'materialized_view', 'foreign_table',
      'function', 'trigger', 'sequence', 'type', 'extension',
    ]
    if (version >= 11) {
      supportedObjectTypes.push('procedure')
    }

    return {
      supportsSchema: true,
      defaultSchema: 'public',
      supportedObjectTypes,
      version,
      versionString: String(version),
    }
  },

  async executeSql(conn: Connection, sql: string): Promise<SqlResult> {
    const raw = await query(conn, sql)
    return toSqlResult(raw)
  },

  async fetchSchemas(conn: Connection): Promise<string[]> {
    const result = await query(conn, `
      SELECT schema_name FROM information_schema.schemata
      WHERE schema_name NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
      ORDER BY schema_name
    `)
    return result.rows.map((r) => r.schema_name as string)
  },

  async fetchAllObjects(conn: Connection, schema = 'public'): Promise<DbObject[]> {
    // 动态导入完整的 metadata 模块避免循环依赖
    const { fetchAllObjects } = await import('./metadata')
    return fetchAllObjects(conn, schema)
  },

  async fetchColumns(conn: Connection, table: string, schema = 'public'): Promise<ColumnInfo[]> {
    const { fetchTableColumns } = await import('./metadata')
    return fetchTableColumns(conn, table, schema)
  },

  async fetchIndexes(conn: Connection, table: string, schema = 'public'): Promise<IndexInfo[]> {
    const { fetchTableIndexes } = await import('./metadata')
    return fetchTableIndexes(conn, table, schema)
  },

  async fetchDDL(conn: Connection, table: string, schema = 'public'): Promise<string> {
    const { fetchDDL } = await import('./ddl')
    return fetchDDL(conn, table, schema)
  },

  getTypeColor(type: string): string {
    return pgGetTypeColor(type)
  },
}

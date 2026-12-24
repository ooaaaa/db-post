/**
 * Oracle 驱动（Thin 模式，无需 Instant Client）
 */

import type { DbDriver, QueryResult, SqlSession, SqlDialect } from './types.js'
import { QueryError } from './types.js'
import { oracleTypeName } from './type-maps/oracle.js'

interface OracleConnectionParams {
  host: string
  port: number
  user: string
  password: string
  sid?: string
  serviceName?: string
  connectString?: string
}

const dialect: SqlDialect = {
  pingSql: 'SELECT banner AS server_version FROM v$version WHERE ROWNUM = 1',
  // v$version 需要系统视图权限，普通业务账号回退到无权限要求的探测语句
  pingFallbackSql: 'SELECT NULL AS server_version FROM DUAL',
  // Oracle 隐式开启事务，无 BEGIN 语句；用空语句占位并由驱动跳过
  beginSql: '',
  commitSql: 'COMMIT',
  rollbackSql: 'ROLLBACK',
  supportsTransaction: true,
}

/** 按连接参数推导 Oracle connectString */
export function buildOracleConnectString(params: OracleConnectionParams): string {
  if (params.connectString) return params.connectString
  const port = params.port ?? 1521
  if (params.serviceName) return `${params.host}:${port}/${params.serviceName}`
  if (params.sid) {
    return `(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${params.host})(PORT=${port}))(CONNECT_DATA=(SID=${params.sid})))`
  }
  return `${params.host}:${port}`
}

export const oracleDriver: DbDriver = {
  dialect,

  async openSession(connection: Record<string, unknown>): Promise<SqlSession> {
    const oracledb = await import('oracledb')
    const params = connection as unknown as OracleConnectionParams
    const connectString = buildOracleConnectString(params)
    const target = `${params.user}@${connectString}`

    const start = Date.now()
    let conn: Awaited<ReturnType<typeof oracledb.default.getConnection>>
    try {
      conn = await oracledb.default.getConnection({
        user: params.user,
        password: params.password,
        connectString,
      })
    } catch (err: unknown) {
      throw new QueryError(formatError(err), Date.now() - start)
    }

    return {
      async query(sql: string, maxRows: number): Promise<QueryResult> {
        const qStart = Date.now()
        console.log(`[Oracle] ${target} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`)
        try {
          const result = await conn.execute(sql, [], {
            outFormat: oracledb.default.OUT_FORMAT_OBJECT,
            maxRows: maxRows + 1, // 多取一条用于检测截断
          })
          const duration = Date.now() - qStart

          const columns =
            result.metaData?.map((m) => ({
              name: m.name,
              dataType: oracleTypeName(m.dbType),
            })) ?? []

          const allRows = (result.rows ?? []) as Record<string, unknown>[]
          const totalFetched = allRows.length
          const truncated = totalFetched > maxRows
          const rows = truncated ? allRows.slice(0, maxRows) : allRows

          console.log(
            `[Oracle] OK ${totalFetched} rows${truncated ? ` (truncated to ${maxRows})` : ''}, ${duration}ms`,
          )

          return {
            columns,
            rows,
            rowCount: result.rowsAffected ?? rows.length,
            totalFetched: truncated ? totalFetched : rows.length,
            truncated,
            duration,
            message: truncated ? `结果已截断，仅显示前 ${maxRows} 条` : undefined,
          }
        } catch (err: unknown) {
          const duration = Date.now() - qStart
          const message = formatError(err)
          console.log(`[Oracle] ERR ${duration}ms: ${message}`)
          throw new QueryError(message, duration)
        }
      },

      async exec(sql: string): Promise<void> {
        // Oracle 无 BEGIN 语句，方言给的是空串，直接跳过
        if (sql.trim().length === 0) return
        await conn.execute(sql)
      },

      async close(): Promise<void> {
        await conn.close().catch(() => {})
      },
    }
  },
}

function formatError(err: unknown): string {
  const oraErr = err as { message?: string }
  return oraErr.message || String(err)
}

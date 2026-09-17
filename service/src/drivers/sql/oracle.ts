/**
 * Oracle 驱动（Thin 模式，无需 Instant Client）
 */

import type { DbDriver, QueryResult } from './types.js'
import { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types.js'

interface OracleConnectionParams {
  host: string
  port: number
  user: string
  password: string
  sid?: string
  serviceName?: string
  connectString?: string
}

export const oracleDriver: DbDriver = {
  async execute(
    connection: Record<string, unknown>,
    sql: string,
    _timeout = DEFAULT_TIMEOUT,
    maxRows = DEFAULT_MAX_ROWS,
  ): Promise<QueryResult> {
    const oracledb = await import('oracledb')
    const params = connection as unknown as OracleConnectionParams

    // 构建连接字符串
    let connectString = params.connectString
    if (!connectString) {
      if (params.serviceName) {
        connectString = `${params.host}:${params.port ?? 1521}/${params.serviceName}`
      } else if (params.sid) {
        connectString = `(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${params.host})(PORT=${params.port ?? 1521}))(CONNECT_DATA=(SID=${params.sid})))`
      } else {
        connectString = `${params.host}:${params.port ?? 1521}`
      }
    }

    const start = Date.now()
    console.log(
      `[Oracle] ${params.user}@${connectString} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`,
    )

    let conn: Awaited<ReturnType<typeof oracledb.default.getConnection>> | null = null
    try {
      conn = await oracledb.default.getConnection({
        user: params.user,
        password: params.password,
        connectString,
      })

      // 设置输出格式为对象数组
      const result = await conn.execute(sql, [], {
        outFormat: oracledb.default.OUT_FORMAT_OBJECT,
        maxRows: maxRows + 1, // 多取一条用于检测截断
      })

      const duration = Date.now() - start

      const columns = result.metaData?.map((m) => ({
        name: m.name,
        dataType: String(m.dbType ?? 'UNKNOWN'),
      })) ?? []

      const allRows = (result.rows ?? []) as Record<string, unknown>[]
      const totalFetched = allRows.length
      const truncated = totalFetched > maxRows
      const rows = truncated ? allRows.slice(0, maxRows) : allRows

      console.log(`[Oracle] OK ${totalFetched} rows${truncated ? ` (truncated to ${maxRows})` : ''}, ${duration}ms`)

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
      const duration = Date.now() - start
      const oraErr = err as { message?: string; errorNum?: number }
      const message = oraErr.message || String(err)
      console.log(`[Oracle] ERR ${duration}ms: ${message}`)
      throw new QueryError(message, duration)
    } finally {
      await conn?.close().catch(() => {})
    }
  },
}

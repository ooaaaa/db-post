/**
 * Neo4j 路由
 * POST /api/neo4j/cypher
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'
import { parseBody } from '../lib/validate.js'
import { neo4jRequestSchema } from '../schemas/neo4j.js'
import { serializeNeo4jValue } from '../lib/neo4j-serialize.js'

export const neo4jRoutes = new Hono()

neo4jRoutes.post('/cypher', async (c) => {
  const parsed = await parseBody(() => c.req.json(), neo4jRequestSchema)
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const { connection: conn, cypher, params, timeout } = parsed.data
  const queryTimeout = timeout ?? 30000
  const cypherParams = params ?? {}

  const start = Date.now()
  console.log(`[Neo4j] ${conn.url}/${conn.database ?? 'neo4j'} -> ${cypher.slice(0, 100)}${cypher.length > 100 ? '...' : ''}`)

  let driver: import('neo4j-driver').Driver | null = null
  try {
    const neo4j = await import('neo4j-driver')
    driver = neo4j.default.driver(
      conn.url,
      neo4j.default.auth.basic(conn.username, conn.password),
      { connectionTimeout: 5000 },
    )

    // 用 WRITE 模式：Agent 需要执行写入型 Cypher，
    // 只读约束由 Token 权限和数据库账号权限控制，不在此处限制
    const session = driver.session({
      database: conn.database ?? 'neo4j',
      defaultAccessMode: neo4j.default.session.WRITE,
    })

    try {
      const result = await session.run(cypher, cypherParams, { timeout: queryTimeout })
      const duration = Date.now() - start

      // 提取列名
      const columns = result.records.length > 0 ? result.records[0].keys as string[] : []

      // 将 Neo4j 记录转为普通对象
      const rows = result.records.map((record) => {
        const row: Record<string, unknown> = {}
        for (const key of record.keys as string[]) {
          row[key] = serializeNeo4jValue(record.get(key))
        }
        return row
      })

      // 写操作计数器
      const summary = result.summary
      const counters = summary.counters.updates()
      const hasCounters = Object.values(counters).some((v) => (v as number) > 0)

      console.log(`[Neo4j] OK ${rows.length} rows, ${duration}ms`)

      return ok(c, {
        columns,
        rows,
        rowCount: rows.length,
        duration,
        ...(hasCounters ? { counters } : {}),
      })
    } finally {
      await session.close()
    }
  } catch (err: unknown) {
    const duration = Date.now() - start
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[Neo4j] ERR ${duration}ms: ${message}`)

    if (message.includes('Failed to connect') || message.includes('Connection refused') || message.includes('ECONNREFUSED')) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration })
  } finally {
    await driver?.close().catch(() => {})
  }
})

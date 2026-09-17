/**
 * Neo4j 路由
 * POST /api/neo4j/cypher
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'

interface Neo4jConnectionParams {
  url: string
  username: string
  password: string
  database?: string
}

export const neo4jRoutes = new Hono()

neo4jRoutes.post('/cypher', async (c) => {
  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, cypher, params, timeout } = body as {
    connection?: Neo4jConnectionParams
    cypher?: string
    params?: Record<string, unknown>
    timeout?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  else {
    if (!connection.url) details.push({ field: 'connection.url', message: '必填字段' })
    if (!connection.username) details.push({ field: 'connection.username', message: '必填字段' })
    if (!connection.password) details.push({ field: 'connection.password', message: '必填字段' })
  }
  if (!cypher || typeof cypher !== 'string') details.push({ field: 'cypher', message: '必填字段' })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const queryTimeout = Math.min(Math.max(timeout ?? 30000, 1000), 300000)
  const conn = connection!
  const cypherParams = params ?? {}

  const start = Date.now()
  console.log(`[Neo4j] ${conn.url}/${conn.database ?? 'neo4j'} -> ${cypher!.slice(0, 100)}${cypher!.length > 100 ? '...' : ''}`)

  let driver: import('neo4j-driver').Driver | null = null
  try {
    const neo4j = await import('neo4j-driver')
    driver = neo4j.default.driver(
      conn.url,
      neo4j.default.auth.basic(conn.username, conn.password),
      { connectionTimeout: 5000 },
    )

    const session = driver.session({
      database: conn.database ?? 'neo4j',
      defaultAccessMode: neo4j.default.session.READ,
    })

    try {
      const result = await session.run(cypher!, cypherParams, { timeout: queryTimeout })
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

/** 将 Neo4j 特殊类型序列化为普通 JSON */
function serializeNeo4jValue(value: unknown): unknown {
  if (value === null || value === undefined) return null

  // Neo4j Integer
  if (typeof value === 'object' && value !== null && 'low' in value && 'high' in value) {
    const neo4jInt = value as { low: number; high: number }
    // 安全范围内返回 number，否则返回字符串
    if (neo4jInt.high === 0 || (neo4jInt.high === -1 && neo4jInt.low < 0)) {
      return neo4jInt.low
    }
    return `${neo4jInt.high * 4294967296 + (neo4jInt.low >>> 0)}`
  }

  // Neo4j Node
  if (typeof value === 'object' && value !== null && 'labels' in value && 'properties' in value) {
    const node = value as { identity: unknown; labels: string[]; properties: Record<string, unknown> }
    return {
      _id: serializeNeo4jValue(node.identity),
      _labels: node.labels,
      ...Object.fromEntries(
        Object.entries(node.properties).map(([k, v]) => [k, serializeNeo4jValue(v)]),
      ),
    }
  }

  // Neo4j Relationship
  if (typeof value === 'object' && value !== null && 'type' in value && 'start' in value && 'end' in value && 'properties' in value) {
    const rel = value as { identity: unknown; type: string; start: unknown; end: unknown; properties: Record<string, unknown> }
    return {
      _id: serializeNeo4jValue(rel.identity),
      _type: rel.type,
      _startId: serializeNeo4jValue(rel.start),
      _endId: serializeNeo4jValue(rel.end),
      ...Object.fromEntries(
        Object.entries(rel.properties).map(([k, v]) => [k, serializeNeo4jValue(v)]),
      ),
    }
  }

  // Neo4j Path
  if (typeof value === 'object' && value !== null && 'segments' in value) {
    const path = value as { segments: Array<{ start: unknown; relationship: unknown; end: unknown }> }
    const nodes: unknown[] = []
    const relationships: unknown[] = []
    for (const seg of path.segments) {
      nodes.push(serializeNeo4jValue(seg.start))
      relationships.push(serializeNeo4jValue(seg.relationship))
    }
    if (path.segments.length > 0) {
      nodes.push(serializeNeo4jValue(path.segments[path.segments.length - 1].end))
    }
    return { nodes, relationships }
  }

  // 数组
  if (Array.isArray(value)) {
    return value.map(serializeNeo4jValue)
  }

  return value
}

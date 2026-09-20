/**
 * Elasticsearch 路由
 * POST /api/elasticsearch/request
 * 纯 HTTP 代理，不依赖 ES SDK
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'
import { parseBody } from '../lib/validate.js'
import { elasticsearchRequestSchema, type ElasticsearchConnection } from '../schemas/elasticsearch.js'

export const elasticsearchRoutes = new Hono()

/** 拼接 base URL 与 path，避免出现双斜杠或缺斜杠 */
export function buildEsUrl(baseUrl: string, path: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}

/** 按连接参数构造认证头，apiKey 优先于 basic */
export function buildEsHeaders(conn: ElasticsearchConnection, isNdjson: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': isNdjson ? 'application/x-ndjson' : 'application/json',
  }
  if (conn.apiKey) {
    headers['Authorization'] = `ApiKey ${conn.apiKey}`
  } else if (conn.username && conn.password !== undefined) {
    headers['Authorization'] = `Basic ${Buffer.from(`${conn.username}:${conn.password}`).toString('base64')}`
  }
  return headers
}

/** 从 ES 错误响应中提取可读信息 */
export function extractEsError(result: unknown, status: number): string {
  if (typeof result === 'object' && result !== null) {
    const error = (result as Record<string, unknown>).error
    if (typeof error === 'string') return error
    if (typeof error === 'object' && error !== null) {
      const e = error as Record<string, unknown>
      if (typeof e.reason === 'string') return e.reason
      if (typeof e.type === 'string') return e.type
    }
  }
  return `ES 返回 HTTP ${status}`
}

elasticsearchRoutes.post('/request', async (c) => {
  const parsed = await parseBody(() => c.req.json(), elasticsearchRequestSchema)
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const { connection: conn, method: httpMethod, path, body: esBody, timeout } = parsed.data
  const reqTimeout = timeout ?? 30000
  const targetUrl = buildEsUrl(conn.url, path)

  const start = Date.now()
  console.log(`[ES] ${httpMethod} ${targetUrl}`)

  try {
    // _bulk 等接口要求 NDJSON，此时 body 以字符串形式透传
    const isNdjson = typeof esBody === 'string'
    const fetchOptions: RequestInit = {
      method: httpMethod,
      headers: buildEsHeaders(conn, isNdjson),
      signal: AbortSignal.timeout(reqTimeout),
    }
    if (esBody !== undefined && esBody !== null && httpMethod !== 'GET' && httpMethod !== 'HEAD') {
      fetchOptions.body = isNdjson ? esBody : JSON.stringify(esBody)
    }

    const response = await fetch(targetUrl, fetchOptions)
    const duration = Date.now() - start

    // 读取响应体
    const contentType = response.headers.get('content-type') || ''
    const result: unknown = contentType.includes('application/json')
      ? await response.json()
      : await response.text()

    // ES 返回 4xx/5xx 翻译为 QUERY_ERROR
    if (!response.ok) {
      const message = extractEsError(result, response.status)
      console.log(`[ES] ERR ${response.status} ${duration}ms: ${message}`)
      return fail(c, {
        code: 'QUERY_ERROR',
        message,
        statusCode: response.status,
        detail: result,
        duration,
      })
    }

    console.log(`[ES] OK ${response.status} ${duration}ms`)
    return ok(c, { statusCode: response.status, result, duration })
  } catch (err: unknown) {
    const duration = Date.now() - start
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[ES] ERR ${duration}ms: ${message}`)

    if (message.includes('fetch failed') || message.includes('ECONNREFUSED') || message.includes('ENOTFOUND')) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration })
    }
    if (message.includes('timed out') || message.includes('AbortError') || message.includes('timeout')) {
      return fail(c, { code: 'QUERY_TIMEOUT', message: `请求超时（${reqTimeout}ms）`, duration })
    }
    return fail(c, { code: 'INTERNAL_ERROR', message, duration })
  }
})

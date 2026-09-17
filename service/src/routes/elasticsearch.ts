/**
 * Elasticsearch 路由
 * POST /api/elasticsearch/request
 * 纯 HTTP 代理，不依赖 ES SDK
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'

interface ESConnectionParams {
  url: string
  username?: string
  password?: string
  apiKey?: string
}

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'HEAD'])

export const elasticsearchRoutes = new Hono()

elasticsearchRoutes.post('/request', async (c) => {
  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, method, path, body: esBody, timeout } = body as {
    connection?: ESConnectionParams
    method?: string
    path?: string
    body?: Record<string, unknown> | null
    timeout?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  else if (!connection.url) details.push({ field: 'connection.url', message: '必填字段' })
  if (!method || typeof method !== 'string') details.push({ field: 'method', message: '必填字段' })
  else if (!ALLOWED_METHODS.has(method.toUpperCase())) details.push({ field: 'method', message: '仅支持 GET/POST/PUT/DELETE/HEAD' })
  if (!path || typeof path !== 'string') details.push({ field: 'path', message: '必填字段' })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const reqTimeout = Math.min(Math.max(timeout ?? 30000, 1000), 300000)
  const conn = connection!
  const httpMethod = method!.toUpperCase()

  // 构建目标 URL
  const baseUrl = conn.url.endsWith('/') ? conn.url.slice(0, -1) : conn.url
  const targetUrl = `${baseUrl}${path!.startsWith('/') ? path! : '/' + path!}`

  const start = Date.now()
  console.log(`[ES] ${httpMethod} ${targetUrl}`)

  try {
    // 构建请求头
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (conn.apiKey) {
      headers['Authorization'] = `ApiKey ${conn.apiKey}`
    } else if (conn.username && conn.password) {
      headers['Authorization'] = `Basic ${Buffer.from(`${conn.username}:${conn.password}`).toString('base64')}`
    }

    // 发起请求
    const fetchOptions: RequestInit = {
      method: httpMethod,
      headers,
      signal: AbortSignal.timeout(reqTimeout),
    }
    if (esBody && httpMethod !== 'GET' && httpMethod !== 'HEAD') {
      fetchOptions.body = JSON.stringify(esBody)
    }

    const response = await fetch(targetUrl, fetchOptions)
    const duration = Date.now() - start

    // 读取响应体
    const contentType = response.headers.get('content-type') || ''
    let result: unknown
    if (contentType.includes('application/json')) {
      result = await response.json()
    } else {
      result = await response.text()
    }

    // ES 返回 4xx/5xx 翻译为 QUERY_ERROR
    if (!response.ok) {
      const message = typeof result === 'object' && result !== null
        ? ((result as Record<string, unknown>).error as Record<string, unknown>)?.reason as string
          || ((result as Record<string, unknown>).error as Record<string, unknown>)?.type as string
          || `ES 返回 HTTP ${response.status}`
        : `ES 返回 HTTP ${response.status}`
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

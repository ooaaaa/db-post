/**
 * HBase 路由
 * POST /api/hbase/action
 * 通过 HBase REST Gateway 代理
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'
import { parseBody } from '../lib/validate.js'
import { hbaseRequestSchema, type HbaseRequest } from '../schemas/hbase.js'
import {
  parseRowResponse,
  parseScanResponse,
  buildPutBody,
  buildTableSchema,
  buildRowPath,
  buildScannerBody,
} from '../lib/hbase-codec.js'

/** REST Gateway 不具备的能力，明确报错而非返回假成功 */
const UNSUPPORTED_BY_REST: Record<string, string> = {
  enableTable: 'HBase REST Gateway 不提供 enable 表能力，请通过 HBase Shell 或 Thrift 接口执行',
  disableTable: 'HBase REST Gateway 不提供 disable 表能力，请通过 HBase Shell 或 Thrift 接口执行',
}

export const hbaseRoutes = new Hono()

hbaseRoutes.post('/action', async (c) => {
  const parsed = await parseBody(() => c.req.json(), hbaseRequestSchema)
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const request = parsed.data

  const unsupported = UNSUPPORTED_BY_REST[request.action]
  if (unsupported) {
    return fail(c, { code: 'QUERY_ERROR', message: unsupported })
  }

  const reqTimeout = request.timeout ?? 30000
  const rawUrl = request.connection.restUrl
  const baseUrl = rawUrl.endsWith('/') ? rawUrl.slice(0, -1) : rawUrl

  const start = Date.now()
  console.log(`[HBase] ${baseUrl} -> ${request.action}`)

  try {
    const result = await executeHBaseAction(baseUrl, request, reqTimeout)
    const duration = Date.now() - start
    console.log(`[HBase] OK ${duration}ms`)
    return ok(c, { result, duration })
  } catch (err: unknown) {
    const duration = Date.now() - start
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[HBase] ERR ${duration}ms: ${message}`)

    if (message.includes('fetch failed') || message.includes('ECONNREFUSED') || message.includes('ENOTFOUND')) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration })
    }
    if (message.includes('timed out') || message.includes('timeout') || message.includes('AbortError')) {
      return fail(c, { code: 'QUERY_TIMEOUT', message: `操作超时（${reqTimeout}ms）`, duration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration })
  }
})

/** 执行 HBase REST 操作 */
async function executeHBaseAction(
  baseUrl: string,
  request: HbaseRequest,
  timeout: number,
): Promise<unknown> {
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' }
  const signal = AbortSignal.timeout(timeout)

  switch (request.action) {
    case 'clusterStatus':
      return parseResponse(await fetch(`${baseUrl}/status/cluster`, { headers, signal }))

    case 'listTables':
      return parseResponse(await fetch(`${baseUrl}/`, { headers, signal }))

    case 'listNamespaces':
      return parseResponse(await fetch(`${baseUrl}/namespaces`, { headers, signal }))

    case 'tableSchema':
      return parseResponse(await fetch(`${baseUrl}/${request.params.table}/schema`, { headers, signal }))

    case 'createTable': {
      const { table, columnFamilies } = request.params
      const res = await fetch(`${baseUrl}/${table}/schema`, {
        method: 'PUT',
        headers,
        signal,
        body: JSON.stringify(buildTableSchema(table, columnFamilies)),
      })
      await ensureOk(res, '创建表失败')
      return { table, success: true }
    }

    case 'deleteTable': {
      const { table } = request.params
      const res = await fetch(`${baseUrl}/${table}/schema`, { method: 'DELETE', headers, signal })
      await ensureOk(res, '删除表失败')
      return { table, success: true }
    }

    case 'get': {
      const { table, rowKey, columns } = request.params
      const res = await fetch(buildRowPath(baseUrl, table, rowKey, columns), { headers, signal })
      if (res.status === 404) return { rowKey, cells: [] }
      return parseRowResponse(await parseResponse(res), rowKey)
    }

    case 'scan': {
      const { table, startRow, stopRow, columns } = request.params
      const limit = request.params.limit ?? 500

      const createRes = await fetch(`${baseUrl}/${table}/scanner`, {
        method: 'PUT',
        headers,
        signal,
        body: JSON.stringify(buildScannerBody({ limit, startRow, stopRow, columns })),
      })
      await ensureOk(createRes, '创建 Scanner 失败')

      const scannerLocation = createRes.headers.get('Location')
      if (!scannerLocation) throw new Error('Scanner 创建成功但未返回 Location')

      try {
        const dataRes = await fetch(scannerLocation, { headers, signal })
        if (dataRes.status === 204) return { rows: [], totalRows: 0, truncated: false }
        const parsed = parseScanResponse(await parseResponse(dataRes), false)
        // 多取的一条只用于判断截断，不返回给调用方
        const truncated = parsed.rows.length > limit
        const rows = truncated ? parsed.rows.slice(0, limit) : parsed.rows
        return { rows, totalRows: rows.length, truncated }
      } finally {
        await fetch(scannerLocation, { method: 'DELETE', headers }).catch(() => {})
      }
    }

    case 'put': {
      const { table, rowKey, cells } = request.params
      const res = await fetch(`${baseUrl}/${table}/${encodeURIComponent(rowKey)}`, {
        method: 'PUT',
        headers,
        signal,
        body: JSON.stringify(buildPutBody(rowKey, cells)),
      })
      await ensureOk(res, '写入失败')
      return { rowKey, success: true }
    }

    case 'delete': {
      const { table, rowKey, columns } = request.params
      const res = await fetch(buildRowPath(baseUrl, table, rowKey, columns), {
        method: 'DELETE',
        headers,
        signal,
      })
      await ensureOk(res, '删除失败')
      return { rowKey, success: true }
    }

    // enableTable / disableTable 已在路由层拦截
    default:
      throw new Error(`未实现的 action: ${request.action}`)
  }
}

/** 非 2xx 时抛出带响应内容的错误 */
async function ensureOk(res: Response, prefix: string): Promise<void> {
  if (res.ok) return
  const text = await res.text().catch(() => '')
  throw new Error(`${prefix}: HTTP ${res.status}${text ? ` ${text.slice(0, 200)}` : ''}`)
}

/** 读取并解析响应体，非 2xx 抛错 */
async function parseResponse(res: Response): Promise<unknown> {
  await ensureOk(res, 'HBase REST 请求失败')
  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('application/json')) return res.json()
  return res.text()
}

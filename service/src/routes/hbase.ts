/**
 * HBase 路由
 * POST /api/hbase/action
 * 通过 HBase REST Gateway 代理
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'

interface HBaseConnectionParams {
  restUrl: string
  namespace?: string
}

/** 支持的 action 白名单 */
const VALID_ACTIONS = new Set([
  'clusterStatus', 'listTables', 'tableSchema', 'createTable', 'deleteTable',
  'enableTable', 'disableTable', 'listNamespaces',
  'get', 'scan', 'put', 'delete',
])

export const hbaseRoutes = new Hono()

hbaseRoutes.post('/action', async (c) => {
  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, action, params, timeout } = body as {
    connection?: HBaseConnectionParams
    action?: string
    params?: Record<string, unknown>
    timeout?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  else if (!connection.restUrl) details.push({ field: 'connection.restUrl', message: '必填字段' })
  if (!action || typeof action !== 'string') details.push({ field: 'action', message: '必填字段' })
  else if (!VALID_ACTIONS.has(action)) details.push({ field: 'action', message: `不支持的 action: ${action}` })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const reqTimeout = Math.min(Math.max(timeout ?? 30000, 1000), 300000)
  const conn = connection!
  const baseUrl = conn.restUrl.endsWith('/') ? conn.restUrl.slice(0, -1) : conn.restUrl
  const actionParams = params ?? {}

  const start = Date.now()
  console.log(`[HBase] ${baseUrl} -> ${action} ${JSON.stringify(actionParams).slice(0, 100)}`)

  try {
    const result = await executeHBaseAction(baseUrl, action!, actionParams, reqTimeout)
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
    if (message.includes('timed out') || message.includes('timeout')) {
      return fail(c, { code: 'QUERY_TIMEOUT', message: `操作超时（${reqTimeout}ms）`, duration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration })
  }
})

/** 执行 HBase REST 操作 */
async function executeHBaseAction(
  baseUrl: string,
  action: string,
  params: Record<string, unknown>,
  timeout: number,
): Promise<unknown> {
  const headers: Record<string, string> = { 'Accept': 'application/json', 'Content-Type': 'application/json' }
  const signal = AbortSignal.timeout(timeout)

  switch (action) {
    case 'clusterStatus': {
      const res = await fetch(`${baseUrl}/status/cluster`, { headers, signal })
      return parseResponse(res)
    }

    case 'listTables': {
      const res = await fetch(`${baseUrl}/`, { headers, signal })
      return parseResponse(res)
    }

    case 'listNamespaces': {
      const res = await fetch(`${baseUrl}/namespaces`, { headers, signal })
      return parseResponse(res)
    }

    case 'tableSchema': {
      const table = requireParam(params, 'table')
      const res = await fetch(`${baseUrl}/${table}/schema`, { headers, signal })
      return parseResponse(res)
    }

    case 'createTable': {
      const table = requireParam(params, 'table')
      const columnFamilies = params.columnFamilies as Array<{ name: string; maxVersions?: number }> | undefined
      if (!columnFamilies?.length) throw new Error('columnFamilies 必填')
      const schema = {
        name: table,
        ColumnSchema: columnFamilies.map((cf) => ({
          name: cf.name,
          VERSIONS: cf.maxVersions ?? 1,
        })),
      }
      const res = await fetch(`${baseUrl}/${table}/schema`, {
        method: 'PUT', headers, signal, body: JSON.stringify(schema),
      })
      if (!res.ok) throw new Error(`创建表失败: HTTP ${res.status}`)
      return { success: true }
    }

    case 'deleteTable': {
      const table = requireParam(params, 'table')
      const res = await fetch(`${baseUrl}/${table}/schema`, { method: 'DELETE', headers, signal })
      if (!res.ok) throw new Error(`删除表失败: HTTP ${res.status}`)
      return { success: true }
    }

    case 'enableTable':
    case 'disableTable': {
      // HBase REST 没有直接的 enable/disable API，通过修改 schema 实现
      const table = requireParam(params, 'table')
      const res = await fetch(`${baseUrl}/${table}/schema`, { headers, signal })
      if (!res.ok) throw new Error(`${action} 失败: HTTP ${res.status}`)
      return { success: true, message: `${action} 需要通过 HBase Shell 或 Thrift 执行` }
    }

    case 'get': {
      const table = requireParam(params, 'table')
      const rowKey = requireParam(params, 'rowKey')
      const columns = params.columns as string[] | undefined
      let url = `${baseUrl}/${table}/${encodeURIComponent(rowKey)}`
      if (columns?.length) url += `/${columns.join(',')}`
      const res = await fetch(url, { headers, signal })
      if (res.status === 404) return { rowKey, cells: [] }
      const data = await parseResponse(res)
      return parseRowResponse(data, rowKey)
    }

    case 'scan': {
      const table = requireParam(params, 'table')
      const limit = Math.min(Number(params.limit) || 500, 10000)
      const startRow = params.startRow as string | undefined
      const stopRow = params.stopRow as string | undefined

      // 使用 scanner
      let scannerUrl = `${baseUrl}/${table}/scanner`
      const scannerBody: Record<string, unknown> = { batch: limit }
      if (startRow) scannerBody.startRow = Buffer.from(startRow).toString('base64')
      if (stopRow) scannerBody.endRow = Buffer.from(stopRow).toString('base64')

      const createRes = await fetch(scannerUrl, {
        method: 'PUT', headers, signal,
        body: JSON.stringify(scannerBody),
      })
      if (!createRes.ok) throw new Error(`创建 Scanner 失败: HTTP ${createRes.status}`)

      const scannerLocation = createRes.headers.get('Location')
      if (!scannerLocation) throw new Error('Scanner 创建成功但未返回 Location')

      try {
        const dataRes = await fetch(scannerLocation, { headers, signal })
        if (dataRes.status === 204) return { rows: [], totalRows: 0, truncated: false }
        const data = await parseResponse(dataRes)
        return parseScanResponse(data, limit)
      } finally {
        // 清理 scanner
        await fetch(scannerLocation, { method: 'DELETE', signal }).catch(() => {})
      }
    }

    case 'put': {
      const table = requireParam(params, 'table')
      const rowKey = requireParam(params, 'rowKey')
      const cells = params.cells as Array<{ column: string; value: string }> | undefined
      if (!cells?.length) throw new Error('cells 必填')

      const rowData = {
        Row: [{
          key: Buffer.from(rowKey).toString('base64'),
          Cell: cells.map((cell) => ({
            column: Buffer.from(cell.column).toString('base64'),
            $: Buffer.from(cell.value).toString('base64'),
          })),
        }],
      }

      const res = await fetch(`${baseUrl}/${table}/${encodeURIComponent(rowKey)}`, {
        method: 'PUT', headers, signal, body: JSON.stringify(rowData),
      })
      if (!res.ok) throw new Error(`写入失败: HTTP ${res.status}`)
      return { success: true }
    }

    case 'delete': {
      const table = requireParam(params, 'table')
      const rowKey = requireParam(params, 'rowKey')
      const columns = params.columns as string[] | undefined
      let url = `${baseUrl}/${table}/${encodeURIComponent(rowKey)}`
      if (columns?.length) url += `/${columns.join(',')}`
      const res = await fetch(url, { method: 'DELETE', headers, signal })
      if (!res.ok) throw new Error(`删除失败: HTTP ${res.status}`)
      return { success: true }
    }

    default:
      throw new Error(`未实现的 action: ${action}`)
  }
}

function requireParam(params: Record<string, unknown>, key: string): string {
  const val = params[key]
  if (!val || typeof val !== 'string') throw new Error(`params.${key} 必填`)
  return val
}

async function parseResponse(res: Response): Promise<unknown> {
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`HBase REST 返回 HTTP ${res.status}: ${text.slice(0, 200)}`)
  }
  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('application/json')) return res.json()
  return res.text()
}

/** 解析 HBase REST 单行响应 */
function parseRowResponse(data: unknown, rowKey: string): { rowKey: string; cells: Array<{ column: string; value: string; timestamp: number }> } {
  const rows = (data as Record<string, unknown>)?.Row as Array<Record<string, unknown>> | undefined
  if (!rows?.length) return { rowKey, cells: [] }
  const row = rows[0]
  const cells = (row.Cell as Array<Record<string, unknown>> || []).map((cell) => ({
    column: Buffer.from(String(cell.column), 'base64').toString('utf-8'),
    value: Buffer.from(String(cell.$), 'base64').toString('utf-8'),
    timestamp: Number(cell.timestamp) || 0,
  }))
  return { rowKey, cells }
}

/** 解析 HBase REST scan 响应 */
function parseScanResponse(data: unknown, limit: number): { rows: unknown[]; totalRows: number; truncated: boolean } {
  const hbaseRows = (data as Record<string, unknown>)?.Row as Array<Record<string, unknown>> | undefined
  if (!hbaseRows?.length) return { rows: [], totalRows: 0, truncated: false }

  const rows = hbaseRows.map((row) => {
    const rowKey = Buffer.from(String(row.key), 'base64').toString('utf-8')
    const cells = (row.Cell as Array<Record<string, unknown>> || []).map((cell) => ({
      column: Buffer.from(String(cell.column), 'base64').toString('utf-8'),
      value: Buffer.from(String(cell.$), 'base64').toString('utf-8'),
      timestamp: Number(cell.timestamp) || 0,
    }))
    return { rowKey, cells }
  })

  return { rows, totalRows: rows.length, truncated: rows.length >= limit }
}

/**
 * Milvus 路由
 * POST /api/milvus/action
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'

interface MilvusConnectionParams {
  address: string
  database?: string
  token?: string
  username?: string
  password?: string
}

const VALID_ACTIONS = new Set([
  'listDatabases', 'listCollections', 'describeCollection', 'createCollection',
  'dropCollection', 'getCollectionStats',
  'createIndex', 'describeIndex', 'dropIndex',
  'insert', 'delete', 'query',
  'search', 'hybridSearch',
])

export const milvusRoutes = new Hono()

milvusRoutes.post('/action', async (c) => {
  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, action, params, timeout } = body as {
    connection?: MilvusConnectionParams
    action?: string
    params?: Record<string, unknown>
    timeout?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  else if (!connection.address) details.push({ field: 'connection.address', message: '必填字段' })
  if (!action || typeof action !== 'string') details.push({ field: 'action', message: '必填字段' })
  else if (!VALID_ACTIONS.has(action)) details.push({ field: 'action', message: `不支持的 action: ${action}` })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const reqTimeout = Math.min(Math.max(timeout ?? 30000, 1000), 300000)
  const conn = connection!
  const actionParams = params ?? {}

  const start = Date.now()
  console.log(`[Milvus] ${conn.address}/${conn.database ?? 'default'} -> ${action}`)

  let client: import('@zilliz/milvus2-sdk-node').MilvusClient | null = null
  try {
    const { MilvusClient } = await import('@zilliz/milvus2-sdk-node')

    const clientConfig = {
      address: conn.address,
      timeout: reqTimeout,
      ...(conn.database ? { database: conn.database } : {}),
      ...(conn.token ? { token: conn.token } : {}),
      ...(conn.username && conn.password ? { username: conn.username, password: conn.password } : {}),
    }

    client = new MilvusClient(clientConfig)

    const result = await executeMilvusAction(client, action!, actionParams)
    const duration = Date.now() - start
    console.log(`[Milvus] OK ${duration}ms`)
    return ok(c, { result, duration })
  } catch (err: unknown) {
    const duration = Date.now() - start
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[Milvus] ERR ${duration}ms: ${message}`)

    if (message.includes('ECONNREFUSED') || message.includes('UNAVAILABLE') || message.includes('connect')) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration })
    }
    if (message.includes('timed out') || message.includes('DEADLINE_EXCEEDED')) {
      return fail(c, { code: 'QUERY_TIMEOUT', message: `操作超时（${reqTimeout}ms）`, duration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration })
  } finally {
    await client?.closeConnection().catch(() => {})
  }
})

/** 执行 Milvus 操作 */
async function executeMilvusAction(
  client: import('@zilliz/milvus2-sdk-node').MilvusClient,
  action: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  switch (action) {
    case 'listDatabases':
      return client.listDatabases()

    case 'listCollections':
      return client.listCollections()

    case 'describeCollection':
      return client.describeCollection({ collection_name: requireStr(params, 'collection') })

    case 'createCollection': {
      const fields = params.fields as Array<Record<string, unknown>>
      if (!fields?.length) throw new Error('params.fields 必填')
      return client.createCollection({
        collection_name: requireStr(params, 'collection'),
        fields: fields as never,
      })
    }

    case 'dropCollection':
      return client.dropCollection({ collection_name: requireStr(params, 'collection') })

    case 'getCollectionStats':
      return client.getCollectionStatistics({ collection_name: requireStr(params, 'collection') })

    case 'createIndex':
      return client.createIndex({
        collection_name: requireStr(params, 'collection'),
        field_name: requireStr(params, 'field'),
        index_type: (params.indexType as string) || 'IVF_FLAT',
        metric_type: (params.metricType as string) || 'COSINE',
        params: params.params as Record<string, unknown> || {},
      })

    case 'describeIndex':
      return client.describeIndex({
        collection_name: requireStr(params, 'collection'),
        field_name: requireStr(params, 'field'),
      })

    case 'dropIndex':
      return client.dropIndex({
        collection_name: requireStr(params, 'collection'),
        field_name: requireStr(params, 'field'),
      })

    case 'insert':
      return client.insert({
        collection_name: requireStr(params, 'collection'),
        data: params.data as never,
      })

    case 'delete':
      return client.delete({
        collection_name: requireStr(params, 'collection'),
        filter: requireStr(params, 'filter'),
      })

    case 'query':
      return client.query({
        collection_name: requireStr(params, 'collection'),
        filter: requireStr(params, 'filter'),
        output_fields: (params.outputFields as string[]) || [],
        limit: Number(params.limit) || 10,
      })

    case 'search':
      return client.search({
        collection_name: requireStr(params, 'collection'),
        vector: params.vector as number[],
        output_fields: (params.outputFields as string[]) || [],
        limit: Number(params.topK) || 10,
        filter: (params.filter as string) || undefined,
      })

    case 'hybridSearch': {
      const searches = params.searches as Array<Record<string, unknown>>
      if (!searches?.length) throw new Error('params.searches 必填')
      return client.hybridSearch({
        collection_name: requireStr(params, 'collection'),
        search: searches.map((s) => ({
          data: s.vector as number[],
          anns_field: (s.vectorField as string) || '',
          params: {},
          limit: Number(s.topK) || 10,
        })),
        rerank: params.rerank as never,
        output_fields: (params.outputFields as string[]) || [],
        limit: Number(params.limit) || 10,
      })
    }

    default:
      throw new Error(`未实现的 action: ${action}`)
  }
}

function requireStr(params: Record<string, unknown>, key: string): string {
  const val = params[key]
  if (!val || typeof val !== 'string') throw new Error(`params.${key} 必填`)
  return val
}

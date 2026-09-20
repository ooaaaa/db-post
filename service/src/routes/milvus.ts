/**
 * Milvus 路由
 * POST /api/milvus/action
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'
import { parseBody } from '../lib/validate.js'
import { milvusRequestSchema, type MilvusRequest } from '../schemas/milvus.js'

export const milvusRoutes = new Hono()

milvusRoutes.post('/action', async (c) => {
  const parsed = await parseBody(() => c.req.json(), milvusRequestSchema)
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const request = parsed.data
  const conn = request.connection
  const reqTimeout = request.timeout ?? 30000

  const start = Date.now()
  console.log(`[Milvus] ${conn.address}/${conn.database ?? 'default'} -> ${request.action}`)

  let client: import('@zilliz/milvus2-sdk-node').MilvusClient | null = null
  try {
    const { MilvusClient } = await import('@zilliz/milvus2-sdk-node')

    const clientConfig = {
      address: conn.address,
      timeout: reqTimeout,
      ...(conn.database ? { database: conn.database } : {}),
      ...(conn.token ? { token: conn.token } : {}),
      ...(conn.username && conn.password !== undefined
        ? { username: conn.username, password: conn.password }
        : {}),
    }

    client = new MilvusClient(clientConfig)

    const result = await executeMilvusAction(client, request)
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

/**
 * 执行 Milvus 操作
 * 参数已由 zod 按 action 校验，这里不再做存在性检查
 */
async function executeMilvusAction(
  client: import('@zilliz/milvus2-sdk-node').MilvusClient,
  request: MilvusRequest,
): Promise<unknown> {
  switch (request.action) {
    case 'listDatabases':
      return client.listDatabases()

    case 'listCollections':
      return client.listCollections()

    case 'describeCollection':
      return client.describeCollection({ collection_name: request.params.collection })

    case 'createCollection':
      return client.createCollection({
        collection_name: request.params.collection,
        fields: request.params.fields as never,
      })

    case 'dropCollection':
      return client.dropCollection({ collection_name: request.params.collection })

    case 'getCollectionStats':
      return client.getCollectionStatistics({ collection_name: request.params.collection })

    case 'createIndex':
      return client.createIndex({
        collection_name: request.params.collection,
        field_name: request.params.field,
        index_type: request.params.indexType ?? 'IVF_FLAT',
        metric_type: request.params.metricType ?? 'COSINE',
        params: request.params.params ?? {},
      })

    case 'describeIndex':
      return client.describeIndex({
        collection_name: request.params.collection,
        field_name: request.params.field,
      })

    case 'dropIndex':
      return client.dropIndex({
        collection_name: request.params.collection,
        field_name: request.params.field,
      })

    case 'insert':
      return client.insert({
        collection_name: request.params.collection,
        data: request.params.data as never,
      })

    case 'delete':
      return client.delete({
        collection_name: request.params.collection,
        filter: request.params.filter,
      })

    case 'query':
      return client.query({
        collection_name: request.params.collection,
        filter: request.params.filter,
        output_fields: request.params.outputFields ?? [],
        limit: request.params.limit ?? 10,
      })

    case 'search':
      return client.search({
        collection_name: request.params.collection,
        vector: request.params.vector,
        ...(request.params.vectorField ? { anns_field: request.params.vectorField } : {}),
        ...(request.params.metricType ? { metric_type: request.params.metricType } : {}),
        ...(request.params.searchParams ? { params: request.params.searchParams } : {}),
        output_fields: request.params.outputFields ?? [],
        limit: request.params.topK ?? 10,
        filter: request.params.filter,
      })

    case 'hybridSearch':
      return client.hybridSearch({
        collection_name: request.params.collection,
        search: request.params.searches.map((s) => ({
          data: s.vector,
          anns_field: s.vectorField,
          params: s.params ?? {},
          limit: s.topK ?? 10,
        })),
        rerank: request.params.rerank as never,
        output_fields: request.params.outputFields ?? [],
        limit: request.params.limit ?? 10,
      })
  }
}

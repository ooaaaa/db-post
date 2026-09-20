/**
 * Milvus 请求 schema
 * POST /api/milvus/action
 */

import { z } from 'zod'
import { addressSchema, nonEmptyString, timeoutSchema } from './common.js'

export const milvusConnectionSchema = z
  .object({
    address: addressSchema,
    database: z.string().min(1).optional(),
    token: z.string().min(1).optional(),
    username: z.string().min(1).optional(),
    password: z.string().optional(),
  })
  .refine((v) => !(v.username !== undefined && v.password === undefined), {
    message: '提供 username 时 password 必填',
    path: ['password'],
  })

/** 只需要 collection 的参数 */
const collectionParams = z.object({ collection: nonEmptyString })

/** collection + field 的参数 */
const collectionFieldParams = z.object({
  collection: nonEmptyString,
  field: nonEmptyString,
})

/** topK 上限与 Milvus 一致 */
const topKSchema = z.number().int('必须是整数').min(1, '不得小于 1').max(16384, '不得大于 16384')

/** 距离度量 */
const metricTypeSchema = z.enum(['COSINE', 'L2', 'IP'])

/** 向量：非空数字数组 */
const vectorSchema = z.array(z.number()).min(1, '向量不得为空')

const base = { connection: milvusConnectionSchema, timeout: timeoutSchema.optional() }

export const milvusRequestSchema = z.discriminatedUnion('action', [
  z.object({ ...base, action: z.literal('listDatabases'), params: z.object({}).optional() }),
  z.object({ ...base, action: z.literal('listCollections'), params: z.object({}).optional() }),
  z.object({ ...base, action: z.literal('describeCollection'), params: collectionParams }),
  z.object({
    ...base,
    action: z.literal('createCollection'),
    params: z.object({
      collection: nonEmptyString,
      fields: z.array(z.record(z.string(), z.unknown())).min(1, '至少一个字段'),
    }),
  }),
  z.object({ ...base, action: z.literal('dropCollection'), params: collectionParams }),
  z.object({ ...base, action: z.literal('getCollectionStats'), params: collectionParams }),
  z.object({
    ...base,
    action: z.literal('createIndex'),
    params: z.object({
      collection: nonEmptyString,
      field: nonEmptyString,
      indexType: z.string().min(1).optional(),
      metricType: metricTypeSchema.optional(),
      params: z.record(z.string(), z.unknown()).optional(),
    }),
  }),
  z.object({ ...base, action: z.literal('describeIndex'), params: collectionFieldParams }),
  z.object({ ...base, action: z.literal('dropIndex'), params: collectionFieldParams }),
  z.object({
    ...base,
    action: z.literal('insert'),
    params: z.object({
      collection: nonEmptyString,
      data: z.array(z.record(z.string(), z.unknown())).min(1, '至少一条数据'),
    }),
  }),
  z.object({
    ...base,
    action: z.literal('delete'),
    params: z.object({ collection: nonEmptyString, filter: nonEmptyString }),
  }),
  z.object({
    ...base,
    action: z.literal('query'),
    params: z.object({
      collection: nonEmptyString,
      filter: nonEmptyString,
      outputFields: z.array(nonEmptyString).optional(),
      limit: z.number().int('必须是整数').min(1, '不得小于 1').max(16384, '不得大于 16384').optional(),
    }),
  }),
  z.object({
    ...base,
    action: z.literal('search'),
    params: z.object({
      collection: nonEmptyString,
      vector: vectorSchema,
      vectorField: z.string().min(1).optional(),
      topK: topKSchema.optional(),
      metricType: metricTypeSchema.optional(),
      filter: z.string().optional(),
      outputFields: z.array(nonEmptyString).optional(),
      searchParams: z.record(z.string(), z.unknown()).optional(),
    }),
  }),
  z.object({
    ...base,
    action: z.literal('hybridSearch'),
    params: z.object({
      collection: nonEmptyString,
      searches: z
        .array(
          z.object({
            vector: vectorSchema,
            vectorField: nonEmptyString,
            topK: topKSchema.optional(),
            params: z.record(z.string(), z.unknown()).optional(),
          }),
        )
        .min(1, '至少一个子搜索'),
      rerank: z.record(z.string(), z.unknown()).optional(),
      outputFields: z.array(nonEmptyString).optional(),
      limit: topKSchema.optional(),
    }),
  }),
])

export type MilvusRequest = z.infer<typeof milvusRequestSchema>
export type MilvusConnection = z.infer<typeof milvusConnectionSchema>
export type MilvusAction = MilvusRequest['action']

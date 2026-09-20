/**
 * Elasticsearch 请求 schema
 * POST /api/elasticsearch/request
 */

import { z } from 'zod'
import { httpUrlSchema, timeoutSchema } from './common.js'

export const elasticsearchConnectionSchema = z
  .object({
    url: httpUrlSchema,
    username: z.string().min(1).optional(),
    password: z.string().optional(),
    apiKey: z.string().min(1).optional(),
  })
  .refine((v) => !(v.username !== undefined && v.password === undefined), {
    message: '提供 username 时 password 必填',
    path: ['password'],
  })

/** HTTP 方法，大小写不敏感，归一化为大写 */
const esMethodSchema = z.preprocess(
  (v) => (typeof v === 'string' ? v.toUpperCase() : v),
  z.enum(['GET', 'POST', 'PUT', 'DELETE', 'HEAD'], { message: '仅支持 GET/POST/PUT/DELETE/HEAD' }),
)

export const elasticsearchRequestSchema = z.object({
  connection: elasticsearchConnectionSchema,
  method: esMethodSchema,
  path: z.string().min(1, '必填字段'),
  // ES 请求体结构自由，也允许 NDJSON 字符串（_bulk）
  body: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown()), z.string(), z.null()]).optional(),
  timeout: timeoutSchema.optional(),
})

export type ElasticsearchRequest = z.infer<typeof elasticsearchRequestSchema>
export type ElasticsearchConnection = z.infer<typeof elasticsearchConnectionSchema>

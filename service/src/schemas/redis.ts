/**
 * Redis 请求 schema
 * POST /api/redis/command
 */

import { z } from 'zod'
import { hostSchema, portSchema, nonEmptyString, shortTimeoutSchema } from './common.js'

export const redisConnectionSchema = z.object({
  host: hostSchema,
  port: portSchema.optional(),
  password: z.string().optional(),
  db: z.number().int('必须是整数').min(0, '不得小于 0').max(15, '不得大于 15').optional(),
  tls: z.boolean().optional(),
  username: z.string().min(1).optional(),
})

export const redisRequestSchema = z.object({
  connection: redisConnectionSchema,
  command: nonEmptyString,
  args: z.array(z.union([z.string(), z.number()])).optional(),
  timeout: shortTimeoutSchema.optional(),
})

export type RedisRequest = z.infer<typeof redisRequestSchema>
export type RedisConnection = z.infer<typeof redisConnectionSchema>

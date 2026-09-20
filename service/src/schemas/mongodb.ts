/**
 * MongoDB 请求 schema
 * POST /api/mongodb/command
 */

import { z } from 'zod'
import { nonEmptyString, timeoutSchema } from './common.js'

export const mongodbConnectionSchema = z.object({
  url: z
    .string()
    .min(1, '必填字段')
    .refine((v) => /^mongodb(\+srv)?:\/\//.test(v), { message: '必须以 mongodb:// 或 mongodb+srv:// 开头' }),
  database: nonEmptyString,
  username: z.string().min(1).optional(),
  password: z.string().optional(),
  authSource: z.string().min(1).optional(),
})

export const mongodbRequestSchema = z.object({
  connection: mongodbConnectionSchema,
  // MongoDB command 是自由结构的 BSON 文档，只约束为非空对象
  command: z.record(z.string(), z.unknown()).refine((v) => Object.keys(v).length > 0, {
    message: '不得为空对象',
  }),
  timeout: timeoutSchema.optional(),
})

export type MongodbRequest = z.infer<typeof mongodbRequestSchema>
export type MongodbConnection = z.infer<typeof mongodbConnectionSchema>

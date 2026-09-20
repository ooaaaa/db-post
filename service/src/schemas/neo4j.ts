/**
 * Neo4j 请求 schema
 * POST /api/neo4j/cypher
 */

import { z } from 'zod'
import { nonEmptyString, timeoutSchema } from './common.js'

export const neo4jConnectionSchema = z.object({
  url: z
    .string()
    .min(1, '必填字段')
    .refine((v) => /^(neo4j|bolt)(\+s|\+ssc)?:\/\//.test(v), {
      message: '必须以 neo4j:// 或 bolt:// 开头',
    }),
  username: nonEmptyString,
  password: z.string().min(1, '必填字段'),
  database: z.string().min(1).optional(),
})

export const neo4jRequestSchema = z.object({
  connection: neo4jConnectionSchema,
  cypher: nonEmptyString,
  params: z.record(z.string(), z.unknown()).optional(),
  timeout: timeoutSchema.optional(),
})

export type Neo4jRequest = z.infer<typeof neo4jRequestSchema>
export type Neo4jConnection = z.infer<typeof neo4jConnectionSchema>

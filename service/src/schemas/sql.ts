/**
 * 关系型数据库请求 schema
 * POST /api/sql/{dbType}
 */

import { z } from 'zod'
import { hostSchema, portSchema, nonEmptyString, timeoutSchema, maxRowsSchema } from './common.js'

/** PostgreSQL 连接参数 */
export const postgresConnectionSchema = z.object({
  host: hostSchema,
  port: portSchema,
  database: nonEmptyString,
  user: nonEmptyString,
  password: z.string(),
  ssl: z.boolean().optional(),
})

/** MySQL 连接参数 */
export const mysqlConnectionSchema = z.object({
  host: hostSchema,
  port: portSchema,
  database: nonEmptyString,
  user: nonEmptyString,
  password: z.string(),
  charset: z.string().min(1).optional(),
  ssl: z.boolean().optional(),
})

/** SQLite 连接参数：memory 模式不需要 path */
export const sqliteConnectionSchema = z
  .object({
    path: z.string().min(1).optional(),
    mode: z.enum(['readonly', 'readwrite', 'memory']).optional(),
  })
  .refine((v) => v.mode === 'memory' || (v.path !== undefined && v.path.length > 0), {
    message: 'mode 非 memory 时 path 必填',
    path: ['path'],
  })

/** SQL Server 连接参数 */
export const mssqlConnectionSchema = z.object({
  host: hostSchema,
  port: portSchema,
  database: nonEmptyString,
  user: nonEmptyString,
  password: z.string(),
  encrypt: z.boolean().optional(),
  trustServerCertificate: z.boolean().optional(),
  instanceName: z.string().min(1).optional(),
})

/**
 * Oracle 连接参数
 * 支持两种寻址方式：直接给 connectString，或给 host + serviceName/sid
 */
export const oracleConnectionSchema = z
  .object({
    user: nonEmptyString,
    password: z.string(),
    connectString: z.string().min(1).optional(),
    host: z.string().min(1).optional(),
    port: portSchema.optional(),
    serviceName: z.string().min(1).optional(),
    sid: z.string().min(1).optional(),
  })
  .refine((v) => Boolean(v.connectString) || Boolean(v.host), {
    message: '必须提供 connectString 或 host',
    path: ['connectString'],
  })

/** dbType 到连接参数 schema 的映射 */
const connectionSchemas = {
  postgres: postgresConnectionSchema,
  mysql: mysqlConnectionSchema,
  sqlite: sqliteConnectionSchema,
  mssql: mssqlConnectionSchema,
  oracle: oracleConnectionSchema,
} as const

/** 支持的 dbType */
export const dbTypeSchema = z.enum(['postgres', 'mysql', 'sqlite', 'mssql', 'oracle'])

export type SqlDbType = z.infer<typeof dbTypeSchema>

/** sql 字段：单条字符串或多条数组 */
const sqlFieldSchema = z.union([
  nonEmptyString,
  z.array(nonEmptyString).min(1, '至少一条 SQL'),
])

/** 按 dbType 构造完整请求体 schema，未知字段直接报错而不是静默丢弃 */
export function sqlRequestSchema(dbType: SqlDbType) {
  return z
    .object({
      connection: connectionSchemas[dbType],
      sql: sqlFieldSchema,
      timeout: timeoutSchema.optional(),
      maxRows: maxRowsSchema.optional(),
      transaction: z.boolean().optional(),
    })
    .strict()
}

/** 连接测试请求体：POST /api/ping */
export const pingRequestSchema = z.discriminatedUnion('dbType', [
  z.object({ dbType: z.literal('postgres'), connection: postgresConnectionSchema, timeout: timeoutSchema.optional() }),
  z.object({ dbType: z.literal('mysql'), connection: mysqlConnectionSchema, timeout: timeoutSchema.optional() }),
  z.object({ dbType: z.literal('sqlite'), connection: sqliteConnectionSchema, timeout: timeoutSchema.optional() }),
  z.object({ dbType: z.literal('mssql'), connection: mssqlConnectionSchema, timeout: timeoutSchema.optional() }),
  z.object({ dbType: z.literal('oracle'), connection: oracleConnectionSchema, timeout: timeoutSchema.optional() }),
])

export type SqlRequest = z.infer<ReturnType<typeof sqlRequestSchema>>
export type PingRequest = z.infer<typeof pingRequestSchema>

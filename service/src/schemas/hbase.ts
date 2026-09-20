/**
 * HBase 请求 schema
 * POST /api/hbase/action
 */

import { z } from 'zod'
import { httpUrlSchema, nonEmptyString, timeoutSchema } from './common.js'

export const hbaseConnectionSchema = z.object({
  restUrl: httpUrlSchema,
  namespace: z.string().min(1).optional(),
})

/** 只需要表名的 action 参数 */
const tableParams = z.object({ table: nonEmptyString })

/** 列族定义 */
const columnFamilySchema = z.object({
  name: nonEmptyString,
  maxVersions: z.number().int('必须是整数').min(1, '不得小于 1').optional(),
})

/** 单元格定义 */
const cellSchema = z.object({
  column: nonEmptyString.refine((v) => v.includes(':'), { message: '格式必须是 列族:列名' }),
  value: z.string(),
})

/**
 * 按 action 区分 params 结构
 * 每个分支单独定义，避免宽松合并导致错误参数被放过
 */
export const hbaseRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('clusterStatus'),
    connection: hbaseConnectionSchema,
    params: z.object({}).optional(),
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('listTables'),
    connection: hbaseConnectionSchema,
    params: z.object({}).optional(),
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('listNamespaces'),
    connection: hbaseConnectionSchema,
    params: z.object({}).optional(),
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('tableSchema'),
    connection: hbaseConnectionSchema,
    params: tableParams,
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('createTable'),
    connection: hbaseConnectionSchema,
    params: z.object({
      table: nonEmptyString,
      columnFamilies: z.array(columnFamilySchema).min(1, '至少一个列族'),
    }),
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('deleteTable'),
    connection: hbaseConnectionSchema,
    params: tableParams,
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('enableTable'),
    connection: hbaseConnectionSchema,
    params: tableParams,
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('disableTable'),
    connection: hbaseConnectionSchema,
    params: tableParams,
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('get'),
    connection: hbaseConnectionSchema,
    params: z.object({
      table: nonEmptyString,
      rowKey: nonEmptyString,
      columns: z.array(nonEmptyString).optional(),
    }),
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('scan'),
    connection: hbaseConnectionSchema,
    params: z.object({
      table: nonEmptyString,
      startRow: z.string().optional(),
      stopRow: z.string().optional(),
      columns: z.array(nonEmptyString).optional(),
      limit: z.number().int('必须是整数').min(1, '不得小于 1').max(10000, '不得大于 10000').optional(),
    }),
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('put'),
    connection: hbaseConnectionSchema,
    params: z.object({
      table: nonEmptyString,
      rowKey: nonEmptyString,
      cells: z.array(cellSchema).min(1, '至少一个单元格'),
    }),
    timeout: timeoutSchema.optional(),
  }),
  z.object({
    action: z.literal('delete'),
    connection: hbaseConnectionSchema,
    params: z.object({
      table: nonEmptyString,
      rowKey: nonEmptyString,
      columns: z.array(nonEmptyString).optional(),
    }),
    timeout: timeoutSchema.optional(),
  }),
])

export type HbaseRequest = z.infer<typeof hbaseRequestSchema>
export type HbaseConnection = z.infer<typeof hbaseConnectionSchema>
export type HbaseAction = HbaseRequest['action']

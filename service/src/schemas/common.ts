/**
 * 公共 schema 片段
 * 超时、行数限制等跨数据源复用的字段
 */

import { z } from 'zod'

/** 主机名或 IP，非空字符串 */
export const hostSchema = z.string().min(1, '必填字段')

/** TCP 端口 */
export const portSchema = z.number().int('必须是整数').min(1, '端口范围 1-65535').max(65535, '端口范围 1-65535')

/** 非空字符串，用于必填的名称类字段 */
export const nonEmptyString = z.string().min(1, '必填字段')

/**
 * 查询超时（毫秒）
 * 默认 30 秒，上限 5 分钟，与设计文档一致
 */
export const timeoutSchema = z
  .number()
  .int('必须是整数')
  .min(1000, '不得小于 1000')
  .max(300000, '不得大于 300000')
  .default(30000)

/** 短超时，用于 Redis 等命令类操作 */
export const shortTimeoutSchema = z
  .number()
  .int('必须是整数')
  .min(500, '不得小于 500')
  .max(30000, '不得大于 30000')
  .default(5000)

/** MQ 操作超时，默认 10 秒，上限 60 秒 */
export const mqTimeoutSchema = z
  .number()
  .int('必须是整数')
  .min(1000, '不得小于 1000')
  .max(60000, '不得大于 60000')
  .default(10000)

/** 结果行数上限，默认 500，上限 10000 */
export const maxRowsSchema = z
  .number()
  .int('必须是整数')
  .min(1, '不得小于 1')
  .max(10000, '不得大于 10000')
  .default(500)

/** HTTP(S) URL */
export const httpUrlSchema = z
  .string()
  .min(1, '必填字段')
  .refine((v) => /^https?:\/\//.test(v), { message: '必须以 http:// 或 https:// 开头' })

/** host:port 形式的地址 */
export const addressSchema = z
  .string()
  .min(1, '必填字段')
  .refine((v) => /^[^\s:]+:\d+$/.test(v), { message: '格式必须是 host:port' })

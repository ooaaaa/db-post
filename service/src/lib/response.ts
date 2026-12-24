/**
 * 统一响应工具
 * 所有接口共用 { ok, data/error } 结构
 */

import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

/** 成功响应 */
export function ok<T>(c: Context, data: T, status: ContentfulStatusCode = 200) {
  return c.json({ ok: true as const, data }, status)
}

/** 错误码类型 */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNSUPPORTED_TYPE'
  | 'CONNECTION_ERROR'
  | 'QUERY_ERROR'
  | 'QUERY_TIMEOUT'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'

/** 错误码到 HTTP 状态码映射 */
const ERROR_STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  VALIDATION_ERROR: 400,
  UNSUPPORTED_TYPE: 400,
  CONNECTION_ERROR: 400,
  QUERY_ERROR: 400,
  QUERY_TIMEOUT: 408,
  UNAUTHORIZED: 401,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
}

interface ErrorOptions {
  code: ErrorCode
  message: string
  duration?: number
  details?: { field: string; message: string }[]
  detail?: unknown
  statusCode?: number
  /** 额外响应头，例如限流时的 Retry-After */
  headers?: Record<string, string>
}

/** 错误响应 */
export function fail(c: Context, opts: ErrorOptions) {
  const status = ERROR_STATUS[opts.code] ?? (500 as ContentfulStatusCode)
  const error: Record<string, unknown> = {
    code: opts.code,
    message: opts.message,
  }
  if (opts.duration !== undefined) error.duration = opts.duration
  if (opts.details) error.details = opts.details
  if (opts.detail !== undefined) error.detail = opts.detail
  if (opts.statusCode !== undefined) error.statusCode = opts.statusCode
  return c.json({ ok: false as const, error }, status, opts.headers)
}

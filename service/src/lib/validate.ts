/**
 * zod 校验结果到统一响应结构的转换
 * 路由只负责调用，不重复拼装错误结构
 */

import type { ZodType, ZodError } from 'zod'

/** 校验失败明细，对应 error.details */
export interface ValidationDetail {
  field: string
  message: string
}

/** 校验结果 */
export type ValidateResult<T> =
  | { success: true; data: T }
  | { success: false; details: ValidationDetail[] }

/** 把 zod 的 issue 路径转为点号分隔的字段名 */
function formatPath(path: readonly (string | number | symbol)[]): string {
  if (path.length === 0) return '(root)'
  return path
    .map((seg) => (typeof seg === 'number' ? `[${seg}]` : String(seg)))
    .join('.')
    .replace(/\.\[/g, '[')
}

/** 把 ZodError 转为 details 数组 */
export function toDetails(error: ZodError): ValidationDetail[] {
  return error.issues.map((issue) => ({
    field: formatPath(issue.path),
    message: issue.message,
  }))
}

/** 用 schema 校验数据，失败时返回结构化明细 */
export function validate<T>(schema: ZodType<T>, input: unknown): ValidateResult<T> {
  const result = schema.safeParse(input)
  if (result.success) return { success: true, data: result.data }
  return { success: false, details: toDetails(result.error) }
}

/** JSON 解析失败与校验失败的统一失败结果 */
export interface ParseFailure {
  success: false
  message: string
  details?: ValidationDetail[]
}

export type ParseResult<T> = { success: true; data: T } | ParseFailure

/**
 * 读取请求体 JSON 并按 schema 校验
 * JSON 非法与校验失败都归一为 VALIDATION_ERROR 语义
 */
export async function parseBody<T>(
  readJson: () => Promise<unknown>,
  schema: ZodType<T>,
): Promise<ParseResult<T>> {
  let raw: unknown
  try {
    raw = await readJson()
  } catch {
    return { success: false, message: '请求体必须是合法的 JSON' }
  }

  const result = validate(schema, raw)
  if (result.success) return { success: true, data: result.data }
  return { success: false, message: '请求参数校验失败', details: result.details }
}

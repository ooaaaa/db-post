import ky, { HTTPError } from 'ky'
import type { APIError } from './types'
import { API_BASE } from './config'
import { getStoredToken, handleUnauthorized } from './auth-session'

// 自定义错误类
export class ApiError extends Error {
  code: string
  detail?: string

  constructor(code: string, message: string, detail?: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.detail = detail
  }
}

// 创建 ky 实例（ky v2 使用 baseUrl）
export const apiClient = ky.create({
  baseUrl: API_BASE,
  timeout: 30000,
  hooks: {
    beforeRequest: [({ request }) => {
      // 统一添加 Token（每次请求重新读取，重新输入后立即生效）
      const token = getStoredToken()
      if (token) {
        request.headers.set('Authorization', `Bearer ${token}`)
      }
    }],
  },
  retry: {
    limit: 2,
    methods: ['post'],
    statusCodes: [408, 502, 503, 504]
  }
})

/** 发送一次 POST 请求 */
function send<T>(endpoint: string, data: unknown): Promise<T> {
  return apiClient.post(endpoint, { json: data }).json<T>()
}

/** 把各种异常归一为 ApiError */
function toApiError(error: unknown): Error {
  if (error instanceof HTTPError) {
    // ky v2 已经把响应体预解析到 error.data，再调 response.json() 会触发 "body stream already read"
    const body = error.data as APIError | undefined
    return new ApiError(
      body?.error?.code || 'UNKNOWN',
      body?.error?.message || '请求失败',
      body?.error?.detail
    )
  }
  return error instanceof Error ? error : new Error(String(error))
}

// 401 后最多重新输入并重试的次数，避免异常情况下无限循环
const MAX_AUTH_RETRIES = 2

// 通用请求方法
export async function request<T>(endpoint: string, data?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send<T>(endpoint, data)
    } catch (error) {
      const isUnauthorized = error instanceof HTTPError && error.response.status === 401
      if (!isUnauthorized) throw toApiError(error)

      // 401：清除失效 Token，弹窗让用户重新输入，拿到新 Token 后重试
      if (attempt >= MAX_AUTH_RETRIES) throw toApiError(error)

      console.warn('[AUTH] Token 失效，等待重新输入')
      const renewed = await handleUnauthorized()
      if (!renewed) throw toApiError(error)
    }
  }
}

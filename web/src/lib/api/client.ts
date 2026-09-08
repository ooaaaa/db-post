import ky, { HTTPError } from 'ky'
import type { APIError } from './types'

// API 基础地址
const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3901'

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

// 获取 Token
function getToken(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem('dbx_token')
}

// 创建 ky 实例（ky v2 使用 baseUrl）
export const apiClient = ky.create({
  baseUrl: API_BASE,
  timeout: 30000,
  hooks: {
    beforeRequest: [({ request }) => {
      // 统一添加 Token
      const token = getToken()
      if (token) {
        request.headers.set('Authorization', `Bearer ${token}`)
      }
    }],
    afterResponse: [async ({ response }) => {
      // 401 统一处理：跳转登录
      if (response.status === 401) {
        if (typeof window !== 'undefined') {
          localStorage.removeItem('dbx_token')
          window.location.href = '/login'
        }
      }
    }]
  },
  retry: {
    limit: 2,
    methods: ['post'],
    statusCodes: [408, 502, 503, 504]
  }
})

// 通用请求方法
export async function request<T>(endpoint: string, data?: unknown): Promise<T> {
  try {
    return await apiClient.post(endpoint, { json: data }).json<T>()
  } catch (error) {
    if (error instanceof HTTPError) {
      // ky v2 已经把响应体预解析到 error.data，再调 response.json() 会触发 "body stream already read"
      const body = error.data as APIError | undefined
      throw new ApiError(
        body?.error?.code || 'UNKNOWN',
        body?.error?.message || '请求失败',
        body?.error?.detail
      )
    }
    throw error
  }
}

/**
 * 前端鉴权会话
 * Token 保存在 localStorage；失效时通过全局弹窗让用户重新输入并覆盖旧值
 */

import ky from 'ky'
import { API_BASE, TOKEN_KEY } from './config'

/** Token 校验结果 */
export type VerifyResult = 'valid' | 'invalid' | 'rate_limited'

/** 触发重新输入 Token 的原因 */
export type AuthRequiredReason = 'expired' | 'missing'

type AuthRequiredListener = (reason: AuthRequiredReason) => void

// 监听者（由全局弹窗注册），避免事件在组件挂载前丢失
const listeners = new Set<AuthRequiredListener>()

// 同一时刻只允许一个弹窗，并发 401 共用同一个 Promise
let pendingReason: AuthRequiredReason | null = null
let pendingResolve: ((token: string | null) => void) | null = null
let pendingPromise: Promise<string | null> | null = null

/** 读取已保存的 Token */
export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(TOKEN_KEY)
}

/** 保存 Token（覆盖旧值） */
export function setStoredToken(token: string): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(TOKEN_KEY, token)
}

/** 清除 Token */
export function clearStoredToken(): void {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(TOKEN_KEY)
}

/**
 * 用指定 Token 请求服务端校验接口
 * 200 -> valid，401 -> invalid，429 -> rate_limited，其他状态或网络异常抛出
 */
export async function verifyToken(token: string): Promise<VerifyResult> {
  const response = await ky.get(`${API_BASE}/api/auth/verify`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10000,
    retry: 0,
    throwHttpErrors: false,
  })
  if (response.status === 200) return 'valid'
  if (response.status === 401) return 'invalid'
  if (response.status === 429) return 'rate_limited'
  throw new Error(`Token 校验接口返回 ${response.status}`)
}

/**
 * 注册需要重新输入 Token 的监听器
 * 若已有待处理的请求，注册后立即回调
 */
export function subscribeAuthRequired(listener: AuthRequiredListener): () => void {
  listeners.add(listener)
  if (pendingReason) listener(pendingReason)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * 请求用户重新输入 Token
 * 返回新 Token；用户取消时返回 null
 */
export function promptForToken(reason: AuthRequiredReason = 'expired'): Promise<string | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  if (pendingPromise) return pendingPromise

  pendingReason = reason
  pendingPromise = new Promise<string | null>((resolve) => {
    pendingResolve = resolve
    for (const listener of listeners) listener(reason)
  })
  return pendingPromise
}

/** 由弹窗调用：结束等待（null 表示用户取消） */
export function settleTokenPrompt(token: string | null): void {
  const resolve = pendingResolve
  pendingResolve = null
  pendingPromise = null
  pendingReason = null
  resolve?.(token)
}

/**
 * 处理 401：清除失效 Token，等待用户重新输入
 * 返回是否拿到了新 Token
 */
export async function handleUnauthorized(): Promise<boolean> {
  const hadToken = Boolean(getStoredToken())
  clearStoredToken()
  // 有旧 Token 说明是失效，没有则是从未登录
  const token = await promptForToken(hadToken ? 'expired' : 'missing')
  return token !== null && token !== ''
}

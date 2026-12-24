/**
 * 错误信息分类
 * 把各驱动抛出的原始错误归类为统一错误码，纯函数便于单测
 */

/** 连接类错误的特征片段，全部按小写比较 */
const CONNECTION_PATTERNS = [
  'econnrefused',
  'enotfound',
  'ehostunreach',
  'enetunreach',
  'econnreset',
  'epipe',
  'getaddrinfo',
  'connection is closed',
  'connection closed',
  'stream isn\'t writeable',
  'failed to connect',
  'connection refused',
  'server selection timed out',
  'no available',
  'unavailable',
  'login failed',
  'password authentication failed',
  'access denied',
  'authentication failed',
  'wrongpass',
  'noauth',
  'fetch failed',
  'connection error',
  '连接失败',
  '没有可用的 nameserver',
]

/** 超时类错误的特征片段，全部按小写比较 */
const TIMEOUT_PATTERNS = [
  'etimedout',
  'timed out',
  'timeout',
  '超时',
  'deadline_exceeded',
  'aborterror',
  'the operation was aborted',
]

function matches(message: string, patterns: string[]): boolean {
  const lower = message.toLowerCase()
  return patterns.some((p) => lower.includes(p))
}

/** 是否为连接类错误 */
export function isConnectionError(message: string): boolean {
  return matches(message, CONNECTION_PATTERNS)
}

/**
 * 是否为超时类错误
 * 连接超时同时命中两类特征，调用方需先判断超时还是先判断连接，按场景决定优先级
 */
export function isTimeoutError(message: string): boolean {
  return matches(message, TIMEOUT_PATTERNS)
}

/** 归类结果 */
export type NetworkErrorCode = 'CONNECTION_ERROR' | 'QUERY_TIMEOUT' | 'QUERY_ERROR'

/**
 * 归类错误
 * 超时优先于连接：ETIMEDOUT 之类既是连接问题也是超时，按超时返回更贴合调用方预期
 */
export function classifyError(message: string): NetworkErrorCode {
  if (isTimeoutError(message)) return 'QUERY_TIMEOUT'
  if (isConnectionError(message)) return 'CONNECTION_ERROR'
  return 'QUERY_ERROR'
}

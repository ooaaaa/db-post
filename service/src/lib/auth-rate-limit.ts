/**
 * 鉴权失败限流
 * 滑动窗口：同一来源在窗口期内失败次数达到上限后暂时拒绝
 */

export interface RateLimitState {
  /** 当前是否允许尝试 */
  allowed: boolean
  /** 被限流时建议等待的秒数 */
  retryAfterSeconds: number
}

export interface AuthFailureLimiterOptions {
  /** 窗口内允许的最大失败次数 */
  maxFailures?: number
  /** 窗口长度（毫秒） */
  windowMs?: number
  /** 当前时间函数，便于单测注入 */
  now?: () => number
}

/** 默认：1 小时内最多 5 次失败 */
export const DEFAULT_MAX_FAILURES = 5
export const DEFAULT_WINDOW_MS = 60 * 60 * 1000

export class AuthFailureLimiter {
  private readonly maxFailures: number
  private readonly windowMs: number
  private readonly now: () => number
  /** key -> 失败时间戳（升序），每个 key 最多保留 maxFailures 条 */
  private readonly failures = new Map<string, number[]>()

  constructor(options: AuthFailureLimiterOptions = {}) {
    this.maxFailures = options.maxFailures ?? DEFAULT_MAX_FAILURES
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS
    this.now = options.now ?? Date.now
  }

  /** 检查来源是否已被限流 */
  check(key: string): RateLimitState {
    const timestamps = this.prune(key)
    if (timestamps.length < this.maxFailures) {
      return { allowed: true, retryAfterSeconds: 0 }
    }
    return {
      allowed: false,
      retryAfterSeconds: this.retryAfter(timestamps[0]!),
    }
  }

  /** 记录一次失败，返回记录后的限流状态 */
  recordFailure(key: string): RateLimitState {
    const timestamps = this.prune(key)
    timestamps.push(this.now())
    // 并发情况下可能多记几条，截断到上限避免无限增长
    if (timestamps.length > this.maxFailures) {
      timestamps.splice(0, timestamps.length - this.maxFailures)
    }
    this.failures.set(key, timestamps)

    if (timestamps.length < this.maxFailures) {
      return { allowed: true, retryAfterSeconds: 0 }
    }
    return {
      allowed: false,
      retryAfterSeconds: this.retryAfter(timestamps[0]!),
    }
  }

  /** 认证成功后清空该来源的失败记录 */
  reset(key: string): void {
    this.failures.delete(key)
  }

  /** 清理窗口外的记录，避免 Map 随来源数量无限增长 */
  cleanup(): void {
    for (const key of this.failures.keys()) {
      this.prune(key)
    }
  }

  /** 取出窗口内的失败时间戳，同时丢弃过期数据 */
  private prune(key: string): number[] {
    const cutoff = this.now() - this.windowMs
    const timestamps = (this.failures.get(key) ?? []).filter((t) => t > cutoff)
    if (timestamps.length === 0) {
      this.failures.delete(key)
    } else {
      this.failures.set(key, timestamps)
    }
    return timestamps
  }

  /** 距离最早一次失败滑出窗口还有多少秒 */
  private retryAfter(oldest: number): number {
    const remainingMs = oldest + this.windowMs - this.now()
    return Math.max(1, Math.ceil(remainingMs / 1000))
  }
}

/**
 * 鉴权失败限流单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AuthFailureLimiter } from '../../src/lib/auth-rate-limit.js'

/** 可手动推进的时钟 */
function createClock(start = 0) {
  let value = start
  return {
    now: () => value,
    advance: (ms: number) => { value += ms },
  }
}

describe('AuthFailureLimiter', () => {
  it('未达上限时放行', () => {
    const limiter = new AuthFailureLimiter({ maxFailures: 5, windowMs: 1000 })
    for (let i = 0; i < 4; i++) {
      assert.equal(limiter.recordFailure('ip').allowed, true)
    }
    assert.equal(limiter.check('ip').allowed, true)
  })

  it('第 5 次失败后进入限流', () => {
    const limiter = new AuthFailureLimiter({ maxFailures: 5, windowMs: 1000 })
    for (let i = 0; i < 4; i++) limiter.recordFailure('ip')

    const state = limiter.recordFailure('ip')
    assert.equal(state.allowed, false)
    assert.ok(state.retryAfterSeconds > 0)
    assert.equal(limiter.check('ip').allowed, false)
  })

  it('按来源独立计数', () => {
    const limiter = new AuthFailureLimiter({ maxFailures: 1, windowMs: 1000 })
    limiter.recordFailure('a')
    assert.equal(limiter.check('a').allowed, false)
    assert.equal(limiter.check('b').allowed, true)
  })

  it('认证成功后清零', () => {
    const limiter = new AuthFailureLimiter({ maxFailures: 2, windowMs: 1000 })
    limiter.recordFailure('ip')
    limiter.reset('ip')
    assert.equal(limiter.check('ip').allowed, true)
  })

  it('窗口结束后自动恢复', () => {
    const clock = createClock()
    const limiter = new AuthFailureLimiter({ maxFailures: 2, windowMs: 1000, now: clock.now })
    limiter.recordFailure('ip')
    limiter.recordFailure('ip')
    assert.equal(limiter.check('ip').allowed, false)

    clock.advance(1001)
    assert.equal(limiter.check('ip').allowed, true)
  })

  it('Retry-After 随窗口推进递减', () => {
    const clock = createClock()
    const limiter = new AuthFailureLimiter({ maxFailures: 1, windowMs: 10_000, now: clock.now })
    const first = limiter.recordFailure('ip')
    assert.equal(first.allowed, false)

    clock.advance(4000)
    const later = limiter.check('ip')
    assert.ok(later.retryAfterSeconds < first.retryAfterSeconds)
    assert.ok(later.retryAfterSeconds > 0)
  })

  it('cleanup 删除过期记录', () => {
    const clock = createClock()
    const limiter = new AuthFailureLimiter({ maxFailures: 1, windowMs: 1000, now: clock.now })
    limiter.recordFailure('ip')
    clock.advance(1001)
    limiter.cleanup()
    assert.equal(limiter.check('ip').allowed, true)
  })
})

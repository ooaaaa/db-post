/**
 * Token 配置解析单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { MIN_TOKEN_LENGTH, resolveAuthToken } from '../../src/lib/auth-token.js'

/** 构造仅含指定变量的环境 */
function env(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return overrides as NodeJS.ProcessEnv
}

describe('resolveAuthToken', () => {
  it('未设置 DBX_TOKEN 时返回 null 并告警，不回退默认值', () => {
    const config = resolveAuthToken(env())
    assert.equal(config.token, null)
    assert.equal(config.warnings.length, 1)
    assert.match(config.warnings[0]!, /未设置 DBX_TOKEN/)
  })

  it('DBX_TOKEN 为空字符串时返回 null', () => {
    const config = resolveAuthToken(env({ DBX_TOKEN: '' }))
    assert.equal(config.token, null)
  })

  it('DBX_TOKEN 仅含空白字符时返回 null', () => {
    const config = resolveAuthToken(env({ DBX_TOKEN: '   \n' }))
    assert.equal(config.token, null)
    assert.ok(config.warnings.some((w) => /未设置 DBX_TOKEN/.test(w)))
  })

  it('自定义强 Token 无告警', () => {
    const config = resolveAuthToken(env({ DBX_TOKEN: 'strong-token-123' }))
    assert.equal(config.token, 'strong-token-123')
    assert.deepEqual(config.warnings, [])
  })

  it('首尾空白自动去除并告警', () => {
    const config = resolveAuthToken(env({ DBX_TOKEN: '  strong-token-123\n' }))
    assert.equal(config.token, 'strong-token-123')
    assert.equal(config.warnings.length, 1)
    assert.match(config.warnings[0]!, /自动去除/)
  })

  it('Token 过短时告警，但不阻断', () => {
    const short = 'a'.repeat(MIN_TOKEN_LENGTH - 1)
    const config = resolveAuthToken(env({ DBX_TOKEN: short }))
    assert.equal(config.token, short)
    assert.equal(config.warnings.length, 1)
    assert.match(config.warnings[0]!, /长度不足/)
  })

  it('Token 内部含空白字符时告警', () => {
    const config = resolveAuthToken(env({ DBX_TOKEN: 'strong token 123' }))
    assert.equal(config.token, 'strong token 123')
    assert.equal(config.warnings.length, 1)
    assert.match(config.warnings[0]!, /空白字符/)
  })

  it('既过短又含空白时输出多条告警', () => {
    const config = resolveAuthToken(env({ DBX_TOKEN: 'a b' }))
    assert.equal(config.warnings.length, 2)
  })
})

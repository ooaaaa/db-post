/**
 * 错误分类单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isConnectionError, isTimeoutError, classifyError } from '../../src/lib/error-class.js'

describe('isConnectionError', () => {
  const positive = [
    'connect ECONNREFUSED 127.0.0.1:5432',
    'getaddrinfo ENOTFOUND badhost',
    'EHOSTUNREACH',
    'Connection is closed.',
    'Connection closed before reply',
    'password authentication failed for user "x"',
    'Access denied for user',
    'Login failed for user',
    'WRONGPASS invalid username-password',
    'NOAUTH Authentication required',
    'Server selection timed out',
    'fetch failed',
    'Connection error: socket hang up',
    'ServiceUnavailable: connection closed',
    'RocketMQ 连接失败 10.0.0.1:10911',
    '没有可用的 NameServer',
    'UNAVAILABLE: ...',
  ]
  for (const msg of positive) {
    it(`识别: ${msg.slice(0, 40)}`, () => assert.equal(isConnectionError(msg), true))
  }

  const negative = ['syntax error at or near "SELEC"', 'Topic 不存在', '索引不存在', 'division by zero']
  for (const msg of negative) {
    it(`不误判: ${msg.slice(0, 40)}`, () => assert.equal(isConnectionError(msg), false))
  }

  it('大小写不敏感', () => {
    assert.equal(isConnectionError('ECONNREFUSED'), true)
    assert.equal(isConnectionError('econnrefused'), true)
  })
})

describe('isTimeoutError', () => {
  const positive = [
    'ETIMEDOUT',
    'operation timed out',
    'Query read timeout',
    'statement timeout',
    'Timeout exceeded',
    'AbortError',
    'the operation was aborted',
    'RocketMQ 请求超时（5000ms）',
    'DEADLINE_EXCEEDED',
  ]
  for (const msg of positive) {
    it(`识别: ${msg.slice(0, 40)}`, () => assert.equal(isTimeoutError(msg), true))
  }

  const negative = ['table not found', 'permission denied', '队列不存在']
  for (const msg of negative) {
    it(`不误判: ${msg.slice(0, 40)}`, () => assert.equal(isTimeoutError(msg), false))
  }

  it('大小写不敏感', () => {
    assert.equal(isTimeoutError('TIMEOUT'), true)
    assert.equal(isTimeoutError('timeout'), true)
  })
})

describe('classifyError', () => {
  it('超时优先于连接', () => {
    // ETIMEDOUT 同时匹配两种模式，应按超时返回
    assert.equal(classifyError('connect ETIMEDOUT'), 'QUERY_TIMEOUT')
  })

  it('纯连接错误', () => {
    assert.equal(classifyError('connect ECONNREFUSED 127.0.0.1:5432'), 'CONNECTION_ERROR')
  })

  it('纯超时错误', () => {
    assert.equal(classifyError('query timed out after 30000ms'), 'QUERY_TIMEOUT')
  })

  it('业务错误回退', () => {
    assert.equal(classifyError('relation "users" does not exist'), 'QUERY_ERROR')
  })

  it('Connection is closed 归类为连接错误', () => {
    assert.equal(classifyError('Connection is closed.'), 'CONNECTION_ERROR')
  })
})

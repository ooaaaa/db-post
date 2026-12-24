/**
 * MySQL 驱动纯函数单测
 * 会话级超时语句与降级逻辑不依赖真实数据库
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sessionTimeoutStatements, applySessionTimeout } from '../../../src/drivers/sql/mysql.js'

describe('sessionTimeoutStatements', () => {
  it('先 MySQL 语法，再 MariaDB 语法', () => {
    assert.deepEqual(sessionTimeoutStatements(30000), [
      'SET SESSION MAX_EXECUTION_TIME = 30000',
      'SET SESSION max_statement_time = 30.000',
    ])
  })

  it('毫秒换算为带三位小数的秒', () => {
    assert.equal(sessionTimeoutStatements(1500)[1], 'SET SESSION max_statement_time = 1.500')
  })
})

describe('applySessionTimeout', () => {
  it('第一条成功时不再尝试第二条', async () => {
    const calls: string[] = []
    await applySessionTimeout(
      {
        async query(sql: string) {
          calls.push(sql)
          return []
        },
      },
      1000,
    )
    assert.deepEqual(calls, ['SET SESSION MAX_EXECUTION_TIME = 1000'])
  })

  it('MySQL 语法失败时降级到 MariaDB 语法', async () => {
    const calls: string[] = []
    await applySessionTimeout(
      {
        async query(sql: string) {
          calls.push(sql)
          if (sql.includes('MAX_EXECUTION_TIME')) throw new Error('Unknown system variable')
          return []
        },
      },
      1000,
    )
    assert.deepEqual(calls, [
      'SET SESSION MAX_EXECUTION_TIME = 1000',
      'SET SESSION max_statement_time = 1.000',
    ])
  })

  it('两种语法都失败时不抛错，由客户端超时兜底', async () => {
    let attempts = 0
    await applySessionTimeout(
      {
        async query() {
          attempts += 1
          throw new Error('unsupported')
        },
      },
      1000,
    )
    assert.equal(attempts, 2)
  })
})

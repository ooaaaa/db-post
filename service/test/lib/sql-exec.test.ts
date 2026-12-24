/**
 * SQL 执行编排单测
 * 用假 session 与假 driver 验证批量、事务、ping 与 NDJSON 逻辑
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeSql,
  executeStatements,
  pingSession,
  extractServerVersion,
  wantsNdjson,
  encodeNdjson,
  toNdjsonLine,
} from '../../src/lib/sql-exec.js'
import { QueryError, type DbDriver, type QueryResult, type SqlSession } from '../../src/drivers/sql/types.js'

/** 构造一个查询结果 */
function result(rows: Record<string, unknown>[], command = 'SELECT'): QueryResult {
  return {
    columns: Object.keys(rows[0] ?? {}).map((name) => ({ name, dataType: 'text' })),
    rows,
    rowCount: rows.length,
    command,
    totalFetched: rows.length,
    truncated: false,
    duration: 1,
  }
}

/** 记录调用序列的假 session */
function fakeSession(options: { failOn?: string } = {}) {
  const log: string[] = []
  const session: SqlSession = {
    async query(sql, maxRows) {
      log.push(`query:${sql}`)
      if (options.failOn && sql === options.failOn) throw new QueryError(`执行失败: ${sql}`, 5)
      return result([{ sql, maxRows }])
    },
    async exec(sql) {
      log.push(`exec:${sql}`)
    },
    async close() {
      log.push('close')
    },
  }
  return { session, log }
}

/** 假驱动，只提供方言 */
function fakeDriver(supportsTransaction = true, pingFallbackSql?: string): DbDriver {
  return {
    dialect: {
      pingSql: 'SELECT 1 AS v',
      pingFallbackSql,
      beginSql: 'BEGIN',
      commitSql: 'COMMIT',
      rollbackSql: 'ROLLBACK',
      supportsTransaction,
    },
    async openSession() {
      throw new Error('测试不应调用 openSession')
    },
  }
}

describe('normalizeSql', () => {
  it('字符串包装为单元素数组', () => {
    assert.deepEqual(normalizeSql('SELECT 1'), ['SELECT 1'])
  })

  it('数组原样返回', () => {
    assert.deepEqual(normalizeSql(['A', 'B']), ['A', 'B'])
  })

  it('单元素数组保持数组形态', () => {
    assert.deepEqual(normalizeSql(['A']), ['A'])
  })
})

describe('executeStatements 非事务模式', () => {
  it('按顺序执行所有语句', async () => {
    const { session, log } = fakeSession()
    const batch = await executeStatements(session, fakeDriver(), ['A', 'B', 'C'], 500, false)
    assert.equal(batch.results.length, 3)
    assert.equal(batch.transaction, false)
    assert.deepEqual(log, ['query:A', 'query:B', 'query:C'])
  })

  it('不发送事务控制语句', async () => {
    const { session, log } = fakeSession()
    await executeStatements(session, fakeDriver(), ['A'], 500, false)
    assert.equal(
      log.some((l) => l.startsWith('exec:')),
      false,
    )
  })

  it('maxRows 传递到 query', async () => {
    const { session } = fakeSession()
    const batch = await executeStatements(session, fakeDriver(), ['A'], 42, false)
    assert.equal(batch.results[0].rows[0].maxRows, 42)
  })

  it('中途失败时错误向上抛出', async () => {
    const { session, log } = fakeSession({ failOn: 'B' })
    await assert.rejects(
      () => executeStatements(session, fakeDriver(), ['A', 'B', 'C'], 500, false),
      /执行失败: B/,
    )
    assert.deepEqual(log, ['query:A', 'query:B'], 'C 不应被执行')
  })
})

describe('executeStatements 事务模式', () => {
  it('成功时包裹 BEGIN 与 COMMIT', async () => {
    const { session, log } = fakeSession()
    const batch = await executeStatements(session, fakeDriver(), ['A', 'B'], 500, true)
    assert.equal(batch.transaction, true)
    assert.deepEqual(log, ['exec:BEGIN', 'query:A', 'query:B', 'exec:COMMIT'])
  })

  it('失败时执行 ROLLBACK 且不 COMMIT', async () => {
    const { session, log } = fakeSession({ failOn: 'B' })
    await assert.rejects(() => executeStatements(session, fakeDriver(), ['A', 'B'], 500, true), /执行失败: B/)
    assert.deepEqual(log, ['exec:BEGIN', 'query:A', 'query:B', 'exec:ROLLBACK'])
    assert.equal(log.includes('exec:COMMIT'), false)
  })

  it('回滚自身失败不掩盖原始错误', async () => {
    const session: SqlSession = {
      async query() {
        throw new QueryError('原始错误', 1)
      },
      async exec(sql) {
        if (sql === 'ROLLBACK') throw new Error('回滚也失败了')
      },
      async close() {},
    }
    await assert.rejects(() => executeStatements(session, fakeDriver(), ['A'], 500, true), /原始错误/)
  })

  it('不支持事务的方言直接报错', async () => {
    const { session, log } = fakeSession()
    await assert.rejects(
      () => executeStatements(session, fakeDriver(false), ['A'], 500, true),
      (err: unknown) => err instanceof QueryError && /不支持事务/.test(err.message),
    )
    assert.deepEqual(log, [], '不应执行任何语句')
  })

  it('方言的 BEGIN 语句被使用', async () => {
    const driver = fakeDriver()
    driver.dialect.beginSql = 'START TRANSACTION'
    const { session, log } = fakeSession()
    await executeStatements(session, driver, ['A'], 500, true)
    assert.equal(log[0], 'exec:START TRANSACTION')
  })
})

describe('extractServerVersion', () => {
  it('取首行首列的字符串值', () => {
    assert.equal(extractServerVersion(result([{ server_version: 'PostgreSQL 16.1' }])), 'PostgreSQL 16.1')
  })

  it('数字值转字符串', () => {
    assert.equal(extractServerVersion(result([{ v: 16 }])), '16')
  })

  it('无数据行返回 undefined', () => {
    assert.equal(extractServerVersion(result([])), undefined)
  })

  it('值为 null 返回 undefined', () => {
    assert.equal(extractServerVersion(result([{ v: null }])), undefined)
  })
})

describe('pingSession', () => {
  it('执行方言的 pingSql 并返回版本', async () => {
    const session: SqlSession = {
      async query(sql) {
        assert.equal(sql, 'SELECT 1 AS v')
        return result([{ v: 'MySQL 8.0' }])
      },
      async exec() {},
      async close() {},
    }
    const ping = await pingSession(session, fakeDriver())
    assert.equal(ping.ok, true)
    assert.equal(ping.serverVersion, 'MySQL 8.0')
    assert.equal(typeof ping.duration, 'number')
  })

  it('ping 只取 1 行', async () => {
    let seenMaxRows = -1
    const session: SqlSession = {
      async query(_sql, maxRows) {
        seenMaxRows = maxRows
        return result([{ v: 1 }])
      },
      async exec() {},
      async close() {},
    }
    await pingSession(session, fakeDriver())
    assert.equal(seenMaxRows, 1)
  })

  it('查询失败时错误上抛', async () => {
    const session: SqlSession = {
      async query() {
        throw new QueryError('连不上', 3)
      },
      async exec() {},
      async close() {},
    }
    await assert.rejects(() => pingSession(session, fakeDriver()), /连不上/)
  })

  it('主探测语句权限不足时回退到备用语句', async () => {
    const calls: string[] = []
    const session: SqlSession = {
      async query(sql) {
        calls.push(sql)
        if (sql === 'SELECT 1 AS v') throw new QueryError('ORA-00942: table or view does not exist', 2)
        return result([{}])
      },
      async exec() {},
      async close() {},
    }
    const ping = await pingSession(session, fakeDriver(true, 'SELECT NULL AS server_version FROM DUAL'))
    assert.equal(ping.ok, true)
    assert.deepEqual(calls, ['SELECT 1 AS v', 'SELECT NULL AS server_version FROM DUAL'])
    assert.equal(ping.serverVersion, undefined)
  })

  it('主探测语句成功时不使用回退语句', async () => {
    const calls: string[] = []
    const session: SqlSession = {
      async query(sql) {
        calls.push(sql)
        return result([{ v: 'ok' }])
      },
      async exec() {},
      async close() {},
    }
    await pingSession(session, fakeDriver(true, 'SELECT 2 AS v'))
    assert.deepEqual(calls, ['SELECT 1 AS v'])
  })

  it('回退语句也失败时抛原始错误', async () => {
    const session: SqlSession = {
      async query(sql) {
        if (sql === 'SELECT 1 AS v') throw new QueryError('原始错误', 1)
        throw new QueryError('回退错误', 1)
      },
      async exec() {},
      async close() {},
    }
    await assert.rejects(
      () => pingSession(session, fakeDriver(true, 'SELECT 2 AS v')),
      /原始错误/,
    )
  })
})

describe('wantsNdjson', () => {
  it('精确匹配时为 true', () => {
    assert.equal(wantsNdjson('application/x-ndjson'), true)
  })

  it('带参数时为 true', () => {
    assert.equal(wantsNdjson('application/x-ndjson; charset=utf-8'), true)
  })

  it('多值中含 ndjson 时为 true', () => {
    assert.equal(wantsNdjson('application/json, application/x-ndjson'), true)
  })

  it('大小写不敏感', () => {
    assert.equal(wantsNdjson('Application/X-NDJSON'), true)
  })

  it('普通 JSON 为 false', () => {
    assert.equal(wantsNdjson('application/json'), false)
  })

  it('缺失 header 为 false', () => {
    assert.equal(wantsNdjson(undefined), false)
    assert.equal(wantsNdjson(''), false)
  })

  it('通配符不视为 ndjson', () => {
    assert.equal(wantsNdjson('*/*'), false)
  })
})

describe('toNdjsonLine 与 encodeNdjson', () => {
  it('单行以换行结尾', () => {
    assert.equal(toNdjsonLine({ a: 1 }), '{"a":1}\n')
  })

  it('首行是元信息，其后每行一条数据', () => {
    const text = encodeNdjson(result([{ id: 1 }, { id: 2 }]))
    const lines = text.trimEnd().split('\n')
    assert.equal(lines.length, 3)

    const meta = JSON.parse(lines[0])
    assert.equal(meta.type, 'meta')
    assert.equal(meta.rowCount, 2)
    assert.equal(meta.command, 'SELECT')
    assert.deepEqual(meta.columns, [{ name: 'id', dataType: 'text' }])

    assert.deepEqual(JSON.parse(lines[1]), { type: 'row', data: { id: 1 } })
    assert.deepEqual(JSON.parse(lines[2]), { type: 'row', data: { id: 2 } })
  })

  it('无数据行时只有元信息', () => {
    const text = encodeNdjson(result([]))
    assert.equal(text.trimEnd().split('\n').length, 1)
  })

  it('每行都是独立可解析的 JSON', () => {
    const text = encodeNdjson(result([{ a: 'x\ny' }]))
    for (const line of text.trimEnd().split('\n')) {
      assert.doesNotThrow(() => JSON.parse(line), `行不可解析: ${line}`)
    }
  })

  it('含换行的字段值不会破坏行结构', () => {
    const text = encodeNdjson(result([{ a: 'line1\nline2' }]))
    assert.equal(text.trimEnd().split('\n').length, 2)
  })
})

/**
 * SQL 路由单测
 * 校验部分用 SQLite 内存库真实执行，验证批量、事务、NDJSON 与 ping
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { sqlRoutes } from '../../src/routes/sql.js'
import { isConnectionError, isTimeoutError } from '../../src/lib/error-class.js'
import { mountRoute, postJson, TEST_TOKEN } from '../helpers/app.js'

const app = mountRoute('/api', sqlRoutes)

/** 每个用例独立的临时库文件，避免相互影响 */
function tempDb(): { conn: { path: string }; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'dbx-test-'))
  return {
    conn: { path: join(dir, 'test.db') },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

const memConn = { mode: 'memory' as const }

describe('dbType 判定', () => {
  it('未知 dbType 返回 UNSUPPORTED_TYPE', async () => {
    const res = await postJson(app, '/api/sql/redis', { connection: {}, sql: 'SELECT 1' })
    assert.equal(res.status, 400)
    assert.equal(res.body.error?.code, 'UNSUPPORTED_TYPE')
    assert.match(res.body.error?.message ?? '', /redis/)
  })

  it('兼容旧路由 /api/{dbType}/sql', async () => {
    const res = await postJson(app, '/api/sqlite/sql', { connection: memConn, sql: 'SELECT 1 AS n' })
    assert.equal(res.body.ok, true)
    assert.equal((res.body.data as { rows: { n: number }[] }).rows[0].n, 1)
  })

  it('旧路由同样校验 dbType', async () => {
    const res = await postJson(app, '/api/mongodb/sql', { connection: {}, sql: 'x' })
    assert.equal(res.body.error?.code, 'UNSUPPORTED_TYPE')
  })
})

describe('参数校验', () => {
  it('缺 sql 返回字段级错误', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { connection: memConn })
    assert.equal(res.status, 400)
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.details?.[0].field, 'sql')
  })

  it('缺 connection 返回字段级错误', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { sql: 'SELECT 1' })
    assert.equal(res.body.error?.details?.[0].field, 'connection')
  })

  it('postgres 缺 database 定位到嵌套字段', async () => {
    const res = await postJson(app, '/api/sql/postgres', {
      connection: { host: 'h', port: 5432, user: 'u', password: 'p' },
      sql: 'SELECT 1',
    })
    assert.equal(res.body.error?.details?.[0].field, 'connection.database')
  })

  it('maxRows 超限被拒绝', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { connection: memConn, sql: 'SELECT 1', maxRows: 99999 })
    assert.equal(res.body.error?.details?.[0].field, 'maxRows')
  })

  it('非法 JSON 返回固定提示', async () => {
    const res = await postJson(app, '/api/sql/sqlite', '{oops')
    assert.equal(res.body.error?.message, '请求体必须是合法的 JSON')
  })
})

describe('单条 SQL 执行', () => {
  it('SELECT 返回 columns 与 rows', async () => {
    const res = await postJson(app, '/api/sql/sqlite', {
      connection: memConn,
      sql: "SELECT 1 AS n, 'a' AS s",
    })
    const data = res.body.data as {
      columns: { name: string }[]
      rows: Record<string, unknown>[]
      rowCount: number
      truncated: boolean
    }
    assert.equal(res.body.ok, true)
    assert.deepEqual(
      data.columns.map((c) => c.name),
      ['n', 's'],
    )
    assert.deepEqual(data.rows, [{ n: 1, s: 'a' }])
    assert.equal(data.rowCount, 1)
    assert.equal(data.truncated, false)
  })

  it('单条 SQL 的 data 直接是结果对象而非数组', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { connection: memConn, sql: 'SELECT 1 AS n' })
    assert.equal(Array.isArray(res.body.data), false)
    assert.equal('rows' in (res.body.data as object), true)
  })

  it('语法错误返回 QUERY_ERROR', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { connection: memConn, sql: 'SELEC 1' })
    assert.equal(res.status, 400)
    assert.equal(res.body.error?.code, 'QUERY_ERROR')
  })

  it('maxRows 截断并标记 truncated', async () => {
    const res = await postJson(app, '/api/sql/sqlite', {
      connection: memConn,
      sql: 'WITH t(n) AS (VALUES (1),(2),(3)) SELECT n FROM t',
      maxRows: 2,
    })
    const data = res.body.data as { rows: unknown[]; truncated: boolean; totalFetched: number }
    assert.equal(data.rows.length, 2)
    assert.equal(data.truncated, true)
    assert.equal(data.totalFetched, 3)
  })
})

describe('批量执行', () => {
  it('sql 为数组时返回 results 数组', async () => {
    const { conn, cleanup } = tempDb()
    try {
      const res = await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: ['CREATE TABLE t(id INTEGER)', 'INSERT INTO t VALUES (1)', 'SELECT COUNT(*) AS c FROM t'],
      })

      const data = res.body.data as {
        results: { rows: Record<string, unknown>[] }[]
        transaction: boolean
        duration: number
      }
      assert.equal(res.body.ok, true)
      assert.equal(data.results.length, 3)
      assert.equal(data.transaction, false)
      assert.equal(data.results[2].rows[0].c, 1)
      assert.equal(typeof data.duration, 'number')
    } finally {
      cleanup()
    }
  })

  it('单元素数组仍返回 results 数组', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { connection: memConn, sql: ['SELECT 1 AS n'] })
    assert.equal((res.body.data as { results: unknown[] }).results.length, 1)
  })

  it('中途失败时整体返回错误', async () => {
    const { conn, cleanup } = tempDb()
    try {
      const res = await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: ['CREATE TABLE t(id INTEGER)', 'SELEC bad', 'INSERT INTO t VALUES (1)'],
      })
      assert.equal(res.body.ok, false)
      assert.equal(res.body.error?.code, 'QUERY_ERROR')
    } finally {
      cleanup()
    }
  })

  it('空数组被校验拒绝', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { connection: memConn, sql: [] })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
  })
})

describe('事务', () => {
  it('成功时数据被提交', async () => {
    const { conn, cleanup } = tempDb()
    try {
      const res = await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: ['CREATE TABLE t(id INTEGER)', 'INSERT INTO t VALUES (1)', 'INSERT INTO t VALUES (2)'],
        transaction: true,
      })
      assert.equal(res.body.ok, true)
      assert.equal((res.body.data as { transaction: boolean }).transaction, true)

      const check = await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: 'SELECT COUNT(*) AS c FROM t',
      })
      assert.equal((check.body.data as { rows: { c: number }[] }).rows[0].c, 2)
    } finally {
      cleanup()
    }
  })

  it('失败时已执行的写入被回滚', async () => {
    const { conn, cleanup } = tempDb()
    try {
      // 先建表，使其在事务外已存在
      await postJson(app, '/api/sql/sqlite', { connection: conn, sql: 'CREATE TABLE t(id INTEGER)' })

      const res = await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: ['INSERT INTO t VALUES (1)', 'INSERT INTO nonexistent VALUES (2)'],
        transaction: true,
      })
      assert.equal(res.body.ok, false)

      const check = await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: 'SELECT COUNT(*) AS c FROM t',
      })
      assert.equal((check.body.data as { rows: { c: number }[] }).rows[0].c, 0, '插入应被回滚')
    } finally {
      cleanup()
    }
  })

  it('非事务模式下失败前的写入被保留', async () => {
    const { conn, cleanup } = tempDb()
    try {
      await postJson(app, '/api/sql/sqlite', { connection: conn, sql: 'CREATE TABLE t(id INTEGER)' })
      await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: ['INSERT INTO t VALUES (1)', 'INSERT INTO nonexistent VALUES (2)'],
      })

      const check = await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: 'SELECT COUNT(*) AS c FROM t',
      })
      assert.equal((check.body.data as { rows: { c: number }[] }).rows[0].c, 1, '未开事务时不回滚')
    } finally {
      cleanup()
    }
  })
})

describe('NDJSON 流式响应', () => {
  it('Accept 为 application/x-ndjson 时逐行输出', async () => {
    const res = await app.request('/api/sql/sqlite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_TOKEN}`,
        Accept: 'application/x-ndjson',
      },
      body: JSON.stringify({
        connection: memConn,
        sql: 'WITH t(n) AS (VALUES (1),(2)) SELECT n FROM t',
      }),
    })

    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /application\/x-ndjson/)

    const lines = (await res.text()).trimEnd().split('\n')
    assert.equal(lines.length, 3, '1 行元信息 + 2 行数据')

    const meta = JSON.parse(lines[0])
    assert.equal(meta.type, 'meta')
    assert.deepEqual(
      (meta.columns as { name: string }[]).map((c) => c.name),
      ['n'],
    )
    assert.deepEqual(JSON.parse(lines[1]), { type: 'row', data: { n: 1 } })
    assert.deepEqual(JSON.parse(lines[2]), { type: 'row', data: { n: 2 } })
  })

  it('流式模式绕过 maxRows 截断', async () => {
    const res = await app.request('/api/sql/sqlite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_TOKEN}`,
        Accept: 'application/x-ndjson',
      },
      body: JSON.stringify({
        connection: memConn,
        sql: 'WITH t(n) AS (VALUES (1),(2),(3)) SELECT n FROM t',
        maxRows: 1,
      }),
    })

    const lines = (await res.text()).trimEnd().split('\n')
    assert.equal(lines.length, 4, '3 条数据都应输出')
  })

  it('批量 SQL 的流式响应含多段元信息', async () => {
    const res = await app.request('/api/sql/sqlite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_TOKEN}`,
        Accept: 'application/x-ndjson',
      },
      body: JSON.stringify({ connection: memConn, sql: ['SELECT 1 AS a', 'SELECT 2 AS b'] }),
    })

    const lines = (await res.text()).trimEnd().split('\n')
    const metas = lines.map((l) => JSON.parse(l)).filter((o) => o.type === 'meta')
    assert.equal(metas.length, 2)
  })

  it('普通 Accept 仍返回 JSON', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { connection: memConn, sql: 'SELECT 1 AS n' })
    assert.equal(res.body.ok, true)
  })
})

describe('POST /api/ping', () => {
  it('SQLite 内存库返回版本号', async () => {
    const res = await postJson(app, '/api/ping', { dbType: 'sqlite', connection: memConn })
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true)

    const data = res.body.data as { ok: boolean; duration: number; serverVersion?: string }
    assert.equal(data.ok, true)
    assert.equal(typeof data.duration, 'number')
    assert.match(data.serverVersion ?? '', /^\d+\.\d+/, 'serverVersion 应为 SQLite 版本号')
  })

  it('缺 dbType 被拒绝', async () => {
    const res = await postJson(app, '/api/ping', { connection: memConn })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
  })

  it('未知 dbType 被拒绝', async () => {
    const res = await postJson(app, '/api/ping', { dbType: 'redis', connection: {} })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
  })

  it('dbType 与连接结构不匹配时被拒绝', async () => {
    const res = await postJson(app, '/api/ping', { dbType: 'postgres', connection: { path: 'a.db' } })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
  })

  it('连接失败返回错误而非崩溃', async () => {
    const res = await postJson(app, '/api/ping', {
      dbType: 'sqlite',
      connection: { path: '/nonexistent-dir/x.db', mode: 'readonly' },
    })
    assert.equal(res.body.ok, false)
  })
})

describe('dataType 规范化', () => {
  it('SQLite 返回声明的列类型', async () => {
    const { conn, cleanup } = tempDb()
    try {
      await postJson(app, '/api/sql/sqlite', {
        connection: conn,
        sql: 'CREATE TABLE t(id INTEGER, name TEXT)',
      })
      const res = await postJson(app, '/api/sql/sqlite', { connection: conn, sql: 'SELECT id, name FROM t' })
      const columns = (res.body.data as { columns: { name: string; dataType: string }[] }).columns
      assert.deepEqual(
        columns.map((c) => [c.name, c.dataType]),
        [
          ['id', 'INTEGER'],
          ['name', 'TEXT'],
        ],
      )
    } finally {
      cleanup()
    }
  })

  it('dataType 不是纯数字字符串', async () => {
    const res = await postJson(app, '/api/sql/sqlite', { connection: memConn, sql: "SELECT 'x' AS s" })
    const columns = (res.body.data as { columns: { dataType: string }[] }).columns
    for (const col of columns) {
      assert.equal(/^\d+$/.test(col.dataType), false, `dataType 不应是裸数字: ${col.dataType}`)
    }
  })
})

describe('isConnectionError', () => {
  const positives = [
    'connect ECONNREFUSED 127.0.0.1:5432',
    'getaddrinfo ENOTFOUND badhost',
    'password authentication failed for user "x"',
    'Access denied for user',
    'Login failed for user',
  ]
  for (const msg of positives) {
    it(`识别为连接错误: ${msg.slice(0, 30)}`, () => assert.equal(isConnectionError(msg), true))
  }

  it('语法错误不误判', () => {
    assert.equal(isConnectionError('syntax error at or near "SELEC"'), false)
  })
})

describe('isTimeoutError', () => {
  it('识别查询超时', () => {
    assert.equal(isTimeoutError('Query read timeout'), true)
    assert.equal(isTimeoutError('canceling statement due to statement timeout'), true)
  })

  it('语法错误不误判', () => {
    assert.equal(isTimeoutError('table not found'), false)
  })
})

/**
 * SQL 请求 schema 单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sqlRequestSchema, pingRequestSchema, dbTypeSchema } from '../../src/schemas/sql.js'

const pgConn = { host: '127.0.0.1', port: 5432, database: 'postgres', user: 'postgres', password: 'pw' }

/** 取第一个错误的字段路径 */
function firstField(result: { success: boolean; error?: { issues: { path: unknown[] }[] } }): string {
  return (result.error?.issues[0].path ?? []).join('.')
}

describe('dbTypeSchema', () => {
  for (const t of ['postgres', 'mysql', 'sqlite', 'mssql', 'oracle']) {
    it(`接受 ${t}`, () => {
      assert.equal(dbTypeSchema.safeParse(t).success, true)
    })
  }

  it('拒绝未知类型', () => {
    assert.equal(dbTypeSchema.safeParse('redis').success, false)
  })
})

describe('postgres 请求校验', () => {
  const schema = sqlRequestSchema('postgres')

  it('完整参数通过', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'SELECT 1' }).success, true)
  })

  it('ssl 可选且保留', () => {
    const r = schema.safeParse({ connection: { ...pgConn, ssl: true }, sql: 'SELECT 1' })
    assert.equal(r.success, true)
    if (r.success) assert.equal((r.data.connection as { ssl?: boolean }).ssl, true)
  })

  it('ssl 非布尔失败', () => {
    assert.equal(schema.safeParse({ connection: { ...pgConn, ssl: 'on' }, sql: 'SELECT 1' }).success, false)
  })

  it('缺 sql 失败', () => {
    const r = schema.safeParse({ connection: pgConn })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'sql')
  })

  it('sql 为空串失败', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: '' }).success, false)
  })

  it('缺 connection 失败', () => {
    const r = schema.safeParse({ sql: 'SELECT 1' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection')
  })

  it('缺 connection.database 定位到具体字段', () => {
    const { database: _drop, ...rest } = pgConn
    const r = schema.safeParse({ connection: rest, sql: 'SELECT 1' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.database')
  })

  it('端口越界失败', () => {
    assert.equal(schema.safeParse({ connection: { ...pgConn, port: 70000 }, sql: 'x' }).success, false)
    assert.equal(schema.safeParse({ connection: { ...pgConn, port: 0 }, sql: 'x' }).success, false)
  })

  it('端口为字符串失败', () => {
    assert.equal(schema.safeParse({ connection: { ...pgConn, port: '5432' }, sql: 'x' }).success, false)
  })

  it('sql 为数组时通过', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: ['SELECT 1', 'SELECT 2'] }).success, true)
  })

  it('sql 为空数组失败', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: [] }).success, false)
  })

  it('sql 数组含空串失败', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: ['SELECT 1', ''] }).success, false)
  })

  it('timeout 越界失败', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'x', timeout: 500 }).success, false)
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'x', timeout: 400000 }).success, false)
  })

  it('timeout 在范围内通过', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'x', timeout: 1000 }).success, true)
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'x', timeout: 300000 }).success, true)
  })

  it('maxRows 越界失败', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'x', maxRows: 0 }).success, false)
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'x', maxRows: 10001 }).success, false)
  })

  it('transaction 必须是布尔', () => {
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'x', transaction: true }).success, true)
    assert.equal(schema.safeParse({ connection: pgConn, sql: 'x', transaction: 'yes' }).success, false)
  })
})

describe('mysql 请求校验', () => {
  const schema = sqlRequestSchema('mysql')
  const conn = { host: 'h', port: 3306, database: 'd', user: 'u', password: '' }

  it('空密码允许', () => {
    assert.equal(schema.safeParse({ connection: conn, sql: 'x' }).success, true)
  })

  it('charset 可选', () => {
    assert.equal(schema.safeParse({ connection: { ...conn, charset: 'utf8mb4' }, sql: 'x' }).success, true)
  })

  it('charset 为空串失败', () => {
    assert.equal(schema.safeParse({ connection: { ...conn, charset: '' }, sql: 'x' }).success, false)
  })

  it('ssl 可选且保留', () => {
    const r = schema.safeParse({ connection: { ...conn, ssl: true }, sql: 'x' })
    assert.equal(r.success, true)
    if (r.success) assert.equal((r.data.connection as { ssl?: boolean }).ssl, true)
  })

  it('ssl 非布尔失败', () => {
    assert.equal(schema.safeParse({ connection: { ...conn, ssl: 'yes' }, sql: 'x' }).success, false)
  })
})

describe('sqlite 请求校验', () => {
  const schema = sqlRequestSchema('sqlite')

  it('给出 path 通过', () => {
    assert.equal(schema.safeParse({ connection: { path: '/tmp/a.db' }, sql: 'x' }).success, true)
  })

  it('memory 模式无需 path', () => {
    assert.equal(schema.safeParse({ connection: { mode: 'memory' }, sql: 'x' }).success, true)
  })

  it('非 memory 且缺 path 失败', () => {
    const r = schema.safeParse({ connection: { mode: 'readonly' }, sql: 'x' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.path')
  })

  it('未知 mode 失败', () => {
    assert.equal(schema.safeParse({ connection: { path: 'a', mode: 'rw' }, sql: 'x' }).success, false)
  })
})

describe('mssql 请求校验', () => {
  const schema = sqlRequestSchema('mssql')
  const conn = { host: 'h', port: 1433, database: 'd', user: 'u', password: 'p' }

  it('基本参数通过', () => {
    assert.equal(schema.safeParse({ connection: conn, sql: 'x' }).success, true)
  })

  it('布尔选项类型错误失败', () => {
    assert.equal(schema.safeParse({ connection: { ...conn, encrypt: 'true' }, sql: 'x' }).success, false)
  })
})

describe('oracle 请求校验', () => {
  const schema = sqlRequestSchema('oracle')

  it('给出 connectString 通过', () => {
    assert.equal(
      schema.safeParse({ connection: { user: 'u', password: 'p', connectString: 'h:1521/SVC' }, sql: 'x' })
        .success,
      true,
    )
  })

  it('给出 host + serviceName 通过', () => {
    assert.equal(
      schema.safeParse({
        connection: { user: 'u', password: 'p', host: 'h', port: 1521, serviceName: 'SVC' },
        sql: 'x',
      }).success,
      true,
    )
  })

  it('既无 connectString 也无 host 失败', () => {
    const r = schema.safeParse({ connection: { user: 'u', password: 'p' }, sql: 'x' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.connectString')
  })
})

describe('pingRequestSchema', () => {
  it('按 dbType 选择对应连接结构', () => {
    assert.equal(pingRequestSchema.safeParse({ dbType: 'postgres', connection: pgConn }).success, true)
  })

  it('dbType 与连接结构不匹配时失败', () => {
    // sqlite 的连接结构不含 host/port，postgres 的必填字段缺失
    assert.equal(pingRequestSchema.safeParse({ dbType: 'postgres', connection: { path: 'a' } }).success, false)
  })

  it('缺 dbType 失败', () => {
    assert.equal(pingRequestSchema.safeParse({ connection: pgConn }).success, false)
  })

  it('未知 dbType 失败', () => {
    assert.equal(pingRequestSchema.safeParse({ dbType: 'redis', connection: {} }).success, false)
  })

  it('sqlite memory 模式通过', () => {
    assert.equal(pingRequestSchema.safeParse({ dbType: 'sqlite', connection: { mode: 'memory' } }).success, true)
  })
})

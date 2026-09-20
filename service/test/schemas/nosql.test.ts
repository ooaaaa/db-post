/**
 * Redis / MongoDB / Neo4j / Elasticsearch 请求 schema 单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { redisRequestSchema } from '../../src/schemas/redis.js'
import { mongodbRequestSchema } from '../../src/schemas/mongodb.js'
import { neo4jRequestSchema } from '../../src/schemas/neo4j.js'
import { elasticsearchRequestSchema } from '../../src/schemas/elasticsearch.js'

function firstField(result: { success: boolean; error?: { issues: { path: unknown[] }[] } }): string {
  return (result.error?.issues[0].path ?? []).join('.')
}

describe('redisRequestSchema', () => {
  const conn = { host: '127.0.0.1', port: 6379 }

  it('最小参数通过', () => {
    assert.equal(redisRequestSchema.safeParse({ connection: { host: 'h' }, command: 'PING' }).success, true)
  })

  it('缺 command 失败', () => {
    const r = redisRequestSchema.safeParse({ connection: conn })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'command')
  })

  it('args 允许字符串与数字混合', () => {
    assert.equal(
      redisRequestSchema.safeParse({ connection: conn, command: 'SCAN', args: [0, 'MATCH', 'a:*', 100] })
        .success,
      true,
    )
  })

  it('args 含对象失败', () => {
    assert.equal(
      redisRequestSchema.safeParse({ connection: conn, command: 'GET', args: [{ a: 1 }] }).success,
      false,
    )
  })

  it('db 越界失败', () => {
    assert.equal(redisRequestSchema.safeParse({ connection: { ...conn, db: 16 }, command: 'PING' }).success, false)
    assert.equal(redisRequestSchema.safeParse({ connection: { ...conn, db: -1 }, command: 'PING' }).success, false)
  })

  it('db 边界值通过', () => {
    assert.equal(redisRequestSchema.safeParse({ connection: { ...conn, db: 0 }, command: 'PING' }).success, true)
    assert.equal(redisRequestSchema.safeParse({ connection: { ...conn, db: 15 }, command: 'PING' }).success, true)
  })

  it('timeout 上限为 30000', () => {
    assert.equal(
      redisRequestSchema.safeParse({ connection: conn, command: 'PING', timeout: 30000 }).success,
      true,
    )
    assert.equal(
      redisRequestSchema.safeParse({ connection: conn, command: 'PING', timeout: 30001 }).success,
      false,
    )
  })
})

describe('mongodbRequestSchema', () => {
  const conn = { url: 'mongodb://127.0.0.1:27017', database: 'test' }

  it('合法请求通过', () => {
    assert.equal(mongodbRequestSchema.safeParse({ connection: conn, command: { ping: 1 } }).success, true)
  })

  it('mongodb+srv 协议通过', () => {
    assert.equal(
      mongodbRequestSchema.safeParse({
        connection: { url: 'mongodb+srv://host/db', database: 'test' },
        command: { ping: 1 },
      }).success,
      true,
    )
  })

  it('非 mongodb 协议失败', () => {
    const r = mongodbRequestSchema.safeParse({
      connection: { url: 'http://127.0.0.1', database: 'test' },
      command: { ping: 1 },
    })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.url')
  })

  it('缺 database 失败', () => {
    const r = mongodbRequestSchema.safeParse({
      connection: { url: 'mongodb://h' },
      command: { ping: 1 },
    })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.database')
  })

  it('command 为空对象失败', () => {
    assert.equal(mongodbRequestSchema.safeParse({ connection: conn, command: {} }).success, false)
  })

  it('command 为数组失败', () => {
    assert.equal(mongodbRequestSchema.safeParse({ connection: conn, command: [] }).success, false)
  })
})

describe('neo4jRequestSchema', () => {
  const conn = { url: 'bolt://127.0.0.1:7687', username: 'neo4j', password: 'pw' }

  it('bolt 协议通过', () => {
    assert.equal(neo4jRequestSchema.safeParse({ connection: conn, cypher: 'RETURN 1' }).success, true)
  })

  it('neo4j+s 协议通过', () => {
    assert.equal(
      neo4jRequestSchema.safeParse({
        connection: { ...conn, url: 'neo4j+s://host:7687' },
        cypher: 'RETURN 1',
      }).success,
      true,
    )
  })

  it('http 协议失败', () => {
    const r = neo4jRequestSchema.safeParse({ connection: { ...conn, url: 'http://h' }, cypher: 'RETURN 1' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.url')
  })

  it('缺 password 失败', () => {
    const r = neo4jRequestSchema.safeParse({
      connection: { url: 'bolt://h', username: 'u' },
      cypher: 'RETURN 1',
    })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.password')
  })

  it('空 password 失败', () => {
    assert.equal(
      neo4jRequestSchema.safeParse({ connection: { ...conn, password: '' }, cypher: 'RETURN 1' }).success,
      false,
    )
  })

  it('缺 cypher 失败', () => {
    assert.equal(neo4jRequestSchema.safeParse({ connection: conn }).success, false)
  })

  it('params 允许任意结构', () => {
    assert.equal(
      neo4jRequestSchema.safeParse({ connection: conn, cypher: 'RETURN $x', params: { x: [1, 2] } }).success,
      true,
    )
  })
})

describe('elasticsearchRequestSchema', () => {
  const conn = { url: 'http://127.0.0.1:9200' }

  it('合法请求通过', () => {
    assert.equal(
      elasticsearchRequestSchema.safeParse({ connection: conn, method: 'GET', path: '/_cluster/health' })
        .success,
      true,
    )
  })

  it('method 小写被归一化为大写', () => {
    const r = elasticsearchRequestSchema.safeParse({ connection: conn, method: 'post', path: '/a/_search' })
    assert.equal(r.success, true)
    if (r.success) assert.equal(r.data.method, 'POST')
  })

  it('不支持的 method 失败', () => {
    assert.equal(
      elasticsearchRequestSchema.safeParse({ connection: conn, method: 'PATCH', path: '/a' }).success,
      false,
    )
  })

  it('非 http 协议失败', () => {
    const r = elasticsearchRequestSchema.safeParse({
      connection: { url: 'ftp://h' },
      method: 'GET',
      path: '/',
    })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.url')
  })

  it('https 协议通过', () => {
    assert.equal(
      elasticsearchRequestSchema.safeParse({
        connection: { url: 'https://h:9243' },
        method: 'GET',
        path: '/',
      }).success,
      true,
    )
  })

  it('提供 username 但缺 password 失败', () => {
    const r = elasticsearchRequestSchema.safeParse({
      connection: { url: 'http://h', username: 'u' },
      method: 'GET',
      path: '/',
    })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.password')
  })

  it('apiKey 单独提供通过', () => {
    assert.equal(
      elasticsearchRequestSchema.safeParse({
        connection: { url: 'http://h', apiKey: 'k' },
        method: 'GET',
        path: '/',
      }).success,
      true,
    )
  })

  it('body 支持对象、数组、字符串和 null', () => {
    for (const body of [{ query: {} }, [1, 2], 'a\nb\n', null]) {
      assert.equal(
        elasticsearchRequestSchema.safeParse({ connection: conn, method: 'POST', path: '/a', body }).success,
        true,
        `body=${JSON.stringify(body)} 应通过`,
      )
    }
  })

  it('缺 path 失败', () => {
    assert.equal(elasticsearchRequestSchema.safeParse({ connection: conn, method: 'GET' }).success, false)
  })
})

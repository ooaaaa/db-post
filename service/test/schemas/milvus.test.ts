/**
 * Milvus 请求 schema 单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { milvusRequestSchema } from '../../src/schemas/milvus.js'

const conn = { address: '127.0.0.1:19530' }

function parse(body: unknown) {
  return milvusRequestSchema.safeParse(body)
}

function firstField(result: { success: boolean; error?: { issues: { path: unknown[] }[] } }): string {
  return (result.error?.issues[0].path ?? []).join('.')
}

describe('连接参数', () => {
  it('address 必须是 host:port', () => {
    assert.equal(parse({ connection: conn, action: 'listCollections' }).success, true)
    const r = parse({ connection: { address: 'localhost' }, action: 'listCollections' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.address')
  })

  it('token 单独提供通过', () => {
    assert.equal(
      parse({ connection: { ...conn, token: 't' }, action: 'listCollections' }).success,
      true,
    )
  })

  it('提供 username 但缺 password 失败', () => {
    const r = parse({ connection: { ...conn, username: 'u' }, action: 'listCollections' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.password')
  })
})

describe('collection 类 action', () => {
  for (const action of ['describeCollection', 'dropCollection', 'getCollectionStats']) {
    it(`${action} 需要 collection`, () => {
      assert.equal(parse({ connection: conn, action, params: { collection: 'c' } }).success, true)
      assert.equal(parse({ connection: conn, action, params: {} }).success, false)
    })
  }

  it('listDatabases 与 listCollections 无需 params', () => {
    assert.equal(parse({ connection: conn, action: 'listDatabases' }).success, true)
    assert.equal(parse({ connection: conn, action: 'listCollections' }).success, true)
  })
})

describe('createCollection', () => {
  it('fields 非空通过', () => {
    assert.equal(
      parse({
        connection: conn,
        action: 'createCollection',
        params: { collection: 'c', fields: [{ name: 'id', data_type: 5 }] },
      }).success,
      true,
    )
  })

  it('fields 为空数组失败', () => {
    assert.equal(
      parse({ connection: conn, action: 'createCollection', params: { collection: 'c', fields: [] } }).success,
      false,
    )
  })
})

describe('索引类 action', () => {
  it('createIndex 的 metricType 受枚举约束', () => {
    assert.equal(
      parse({
        connection: conn,
        action: 'createIndex',
        params: { collection: 'c', field: 'v', metricType: 'COSINE' },
      }).success,
      true,
    )
    assert.equal(
      parse({
        connection: conn,
        action: 'createIndex',
        params: { collection: 'c', field: 'v', metricType: 'HAMMING2' },
      }).success,
      false,
    )
  })

  it('describeIndex 与 dropIndex 需要 collection 与 field', () => {
    for (const action of ['describeIndex', 'dropIndex']) {
      assert.equal(parse({ connection: conn, action, params: { collection: 'c', field: 'v' } }).success, true)
      assert.equal(parse({ connection: conn, action, params: { collection: 'c' } }).success, false)
    }
  })
})

describe('数据操作', () => {
  it('insert 的 data 非空', () => {
    assert.equal(
      parse({ connection: conn, action: 'insert', params: { collection: 'c', data: [{ id: 1 }] } }).success,
      true,
    )
    assert.equal(
      parse({ connection: conn, action: 'insert', params: { collection: 'c', data: [] } }).success,
      false,
    )
  })

  it('delete 需要 filter', () => {
    assert.equal(
      parse({ connection: conn, action: 'delete', params: { collection: 'c', filter: 'id in [1]' } }).success,
      true,
    )
    assert.equal(parse({ connection: conn, action: 'delete', params: { collection: 'c' } }).success, false)
  })

  it('query 的 limit 受上限约束', () => {
    assert.equal(
      parse({ connection: conn, action: 'query', params: { collection: 'c', filter: 'a>1', limit: 16384 } })
        .success,
      true,
    )
    assert.equal(
      parse({ connection: conn, action: 'query', params: { collection: 'c', filter: 'a>1', limit: 16385 } })
        .success,
      false,
    )
  })
})

describe('search', () => {
  it('向量非空通过', () => {
    assert.equal(
      parse({ connection: conn, action: 'search', params: { collection: 'c', vector: [0.1, 0.2] } }).success,
      true,
    )
  })

  it('向量为空数组失败', () => {
    const r = parse({ connection: conn, action: 'search', params: { collection: 'c', vector: [] } })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'params.vector')
  })

  it('向量含非数字失败', () => {
    assert.equal(
      parse({ connection: conn, action: 'search', params: { collection: 'c', vector: ['a'] } }).success,
      false,
    )
  })

  it('topK 上限 16384', () => {
    assert.equal(
      parse({ connection: conn, action: 'search', params: { collection: 'c', vector: [1], topK: 16384 } })
        .success,
      true,
    )
    assert.equal(
      parse({ connection: conn, action: 'search', params: { collection: 'c', vector: [1], topK: 16385 } })
        .success,
      false,
    )
  })
})

describe('hybridSearch', () => {
  it('searches 非空且每项需要 vectorField', () => {
    assert.equal(
      parse({
        connection: conn,
        action: 'hybridSearch',
        params: { collection: 'c', searches: [{ vector: [1], vectorField: 'v' }] },
      }).success,
      true,
    )
  })

  it('searches 项缺 vectorField 失败', () => {
    const r = parse({
      connection: conn,
      action: 'hybridSearch',
      params: { collection: 'c', searches: [{ vector: [1] }] },
    })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'params.searches.0.vectorField')
  })

  it('searches 为空数组失败', () => {
    assert.equal(
      parse({ connection: conn, action: 'hybridSearch', params: { collection: 'c', searches: [] } }).success,
      false,
    )
  })
})

describe('action 白名单', () => {
  it('未知 action 失败', () => {
    assert.equal(parse({ connection: conn, action: 'flush', params: {} }).success, false)
  })

  it('缺 action 失败', () => {
    assert.equal(parse({ connection: conn, params: {} }).success, false)
  })
})

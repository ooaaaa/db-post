/**
 * HBase 请求 schema 单测
 * 重点验证按 action 区分的 params 结构
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { hbaseRequestSchema } from '../../src/schemas/hbase.js'

const conn = { restUrl: 'http://127.0.0.1:8080' }

function parse(body: unknown) {
  return hbaseRequestSchema.safeParse(body)
}

function firstField(result: { success: boolean; error?: { issues: { path: unknown[] }[] } }): string {
  return (result.error?.issues[0].path ?? []).join('.')
}

describe('无参数类 action', () => {
  for (const action of ['clusterStatus', 'listTables', 'listNamespaces']) {
    it(`${action} 无需 params`, () => {
      assert.equal(parse({ connection: conn, action }).success, true)
    })

    it(`${action} 传空 params 也通过`, () => {
      assert.equal(parse({ connection: conn, action, params: {} }).success, true)
    })
  }
})

describe('表名类 action', () => {
  for (const action of ['tableSchema', 'deleteTable']) {
    it(`${action} 需要 table`, () => {
      assert.equal(parse({ connection: conn, action, params: { table: 't' } }).success, true)
      const r = parse({ connection: conn, action, params: {} })
      assert.equal(r.success, false)
      assert.equal(firstField(r), 'params.table')
    })
  }
})

describe('createTable', () => {
  it('完整参数通过', () => {
    assert.equal(
      parse({
        connection: conn,
        action: 'createTable',
        params: { table: 't', columnFamilies: [{ name: 'cf1', maxVersions: 3 }] },
      }).success,
      true,
    )
  })

  it('maxVersions 可省略', () => {
    assert.equal(
      parse({ connection: conn, action: 'createTable', params: { table: 't', columnFamilies: [{ name: 'cf' }] } })
        .success,
      true,
    )
  })

  it('columnFamilies 为空数组失败', () => {
    const r = parse({ connection: conn, action: 'createTable', params: { table: 't', columnFamilies: [] } })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'params.columnFamilies')
  })

  it('缺 columnFamilies 失败', () => {
    assert.equal(parse({ connection: conn, action: 'createTable', params: { table: 't' } }).success, false)
  })

  it('maxVersions 小于 1 失败', () => {
    assert.equal(
      parse({
        connection: conn,
        action: 'createTable',
        params: { table: 't', columnFamilies: [{ name: 'cf', maxVersions: 0 }] },
      }).success,
      false,
    )
  })
})

describe('put', () => {
  it('cells 的 column 必须含冒号', () => {
    assert.equal(
      parse({
        connection: conn,
        action: 'put',
        params: { table: 't', rowKey: 'r', cells: [{ column: 'info:name', value: 'Alice' }] },
      }).success,
      true,
    )

    const r = parse({
      connection: conn,
      action: 'put',
      params: { table: 't', rowKey: 'r', cells: [{ column: 'name', value: 'Alice' }] },
    })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'params.cells.0.column')
  })

  it('value 允许空串', () => {
    assert.equal(
      parse({
        connection: conn,
        action: 'put',
        params: { table: 't', rowKey: 'r', cells: [{ column: 'cf:c', value: '' }] },
      }).success,
      true,
    )
  })

  it('cells 为空数组失败', () => {
    assert.equal(
      parse({ connection: conn, action: 'put', params: { table: 't', rowKey: 'r', cells: [] } }).success,
      false,
    )
  })

  it('缺 rowKey 失败', () => {
    assert.equal(
      parse({ connection: conn, action: 'put', params: { table: 't', cells: [{ column: 'a:b', value: 'v' }] } })
        .success,
      false,
    )
  })
})

describe('scan', () => {
  it('仅 table 即可', () => {
    assert.equal(parse({ connection: conn, action: 'scan', params: { table: 't' } }).success, true)
  })

  it('支持 columns 与行区间', () => {
    assert.equal(
      parse({
        connection: conn,
        action: 'scan',
        params: { table: 't', startRow: 'a', stopRow: 'z', columns: ['cf:a'], limit: 100 },
      }).success,
      true,
    )
  })

  it('limit 越界失败', () => {
    assert.equal(parse({ connection: conn, action: 'scan', params: { table: 't', limit: 0 } }).success, false)
    assert.equal(parse({ connection: conn, action: 'scan', params: { table: 't', limit: 10001 } }).success, false)
  })

  it('startRow 允许空串', () => {
    assert.equal(parse({ connection: conn, action: 'scan', params: { table: 't', startRow: '' } }).success, true)
  })
})

describe('get 与 delete', () => {
  for (const action of ['get', 'delete']) {
    it(`${action} 需要 table 与 rowKey`, () => {
      assert.equal(parse({ connection: conn, action, params: { table: 't', rowKey: 'r' } }).success, true)
      assert.equal(parse({ connection: conn, action, params: { table: 't' } }).success, false)
    })

    it(`${action} 的 columns 可选`, () => {
      assert.equal(
        parse({ connection: conn, action, params: { table: 't', rowKey: 'r', columns: ['cf:a'] } }).success,
        true,
      )
    })
  }
})

describe('action 与连接校验', () => {
  it('未知 action 失败', () => {
    assert.equal(parse({ connection: conn, action: 'compact', params: {} }).success, false)
  })

  it('缺 action 失败', () => {
    assert.equal(parse({ connection: conn, params: {} }).success, false)
  })

  it('缺 restUrl 失败', () => {
    const r = parse({ connection: {}, action: 'listTables' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.restUrl')
  })

  it('restUrl 非 http 协议失败', () => {
    assert.equal(parse({ connection: { restUrl: 'tcp://h' }, action: 'listTables' }).success, false)
  })

  it('enableTable/disableTable 在 schema 层通过，由路由层拒绝', () => {
    assert.equal(parse({ connection: conn, action: 'enableTable', params: { table: 't' } }).success, true)
    assert.equal(parse({ connection: conn, action: 'disableTable', params: { table: 't' } }).success, true)
  })
})

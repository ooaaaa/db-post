/**
 * HBase 路由单测
 * 重点验证 enable/disable 不再返回假成功，以及 scan 的截断判定
 */

import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { hbaseRoutes } from '../../src/routes/hbase.js'
import { toBase64 } from '../../src/lib/hbase-codec.js'
import { mockFetch, type FetchMock } from '../helpers/mock-fetch.js'
import { mountRoute, postJson } from '../helpers/app.js'

const app = mountRoute('/api/hbase', hbaseRoutes)
const conn = { restUrl: 'http://127.0.0.1:8080' }

let active: FetchMock | null = null

afterEach(() => {
  active?.restore()
  active = null
})

/** 构造 scan 响应的行数据 */
function scanRows(count: number) {
  return {
    Row: Array.from({ length: count }, (_, i) => ({
      key: toBase64(`r${i}`),
      Cell: [{ column: toBase64('cf:a'), $: toBase64(`v${i}`), timestamp: 1 }],
    })),
  }
}

describe('REST 不支持的操作', () => {
  for (const action of ['enableTable', 'disableTable']) {
    it(`${action} 返回 QUERY_ERROR 而非假成功`, async () => {
      active = mockFetch([])
      const res = await postJson(app, '/api/hbase/action', {
        connection: conn,
        action,
        params: { table: 't' },
      })

      assert.equal(res.status, 400)
      assert.equal(res.body.ok, false)
      assert.equal(res.body.error?.code, 'QUERY_ERROR')
      assert.match(res.body.error?.message ?? '', /HBase Shell 或 Thrift/)
      assert.equal(active.calls.length, 0, '不应发起任何请求')
    })
  }
})

describe('元数据类 action', () => {
  it('clusterStatus 请求 /status/cluster', async () => {
    active = mockFetch([{ match: '/status/cluster', response: { json: { LiveNodes: [] } } }])
    const res = await postJson(app, '/api/hbase/action', { connection: conn, action: 'clusterStatus' })
    assert.equal(res.body.ok, true)
    assert.match(active.calls[0].url, /\/status\/cluster$/)
  })

  it('listTables 请求根路径', async () => {
    active = mockFetch([{ match: '8080/', response: { json: { table: [] } } }])
    const res = await postJson(app, '/api/hbase/action', { connection: conn, action: 'listTables' })
    assert.equal(res.body.ok, true)
  })

  it('listNamespaces 请求 /namespaces', async () => {
    active = mockFetch([{ match: '/namespaces', response: { json: { Namespace: ['default'] } } }])
    const res = await postJson(app, '/api/hbase/action', { connection: conn, action: 'listNamespaces' })
    assert.equal(res.body.ok, true)
  })

  it('tableSchema 请求表 schema', async () => {
    active = mockFetch([{ match: '/t/schema', response: { json: { name: 't' } } }])
    await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'tableSchema',
      params: { table: 't' },
    })
    assert.match(active.calls[0].url, /\/t\/schema$/)
    assert.equal(active.calls[0].method, 'GET')
  })

  it('指定 namespace 时使用 namespace:table 路径', async () => {
    active = mockFetch([{ match: '/app:t/schema', response: { json: { name: 'app:t' } } }])
    const res = await postJson(app, '/api/hbase/action', {
      connection: { ...conn, namespace: 'app' },
      action: 'tableSchema',
      params: { table: 't' },
    })
    assert.equal(res.body.ok, true)
    assert.match(active.calls[0].url, /\/app:t\/schema$/)
  })

  it('restUrl 末尾斜杠不产生双斜杠', async () => {
    active = mockFetch([{ match: '/t/schema', response: { json: {} } }])
    await postJson(app, '/api/hbase/action', {
      connection: { restUrl: 'http://127.0.0.1:8080/' },
      action: 'tableSchema',
      params: { table: 't' },
    })
    assert.equal(active.calls[0].url, 'http://127.0.0.1:8080/t/schema')
  })
})

describe('createTable 与 deleteTable', () => {
  it('createTable 用 PUT 提交列族 schema', async () => {
    active = mockFetch([{ match: '/t/schema', method: 'PUT', response: { status: 200, json: {} } }])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'createTable',
      params: { table: 't', columnFamilies: [{ name: 'cf1', maxVersions: 3 }] },
    })

    assert.equal(res.body.ok, true)
    const body = JSON.parse(active.calls[0].body ?? '{}')
    assert.equal(body.name, 't')
    assert.equal(body.ColumnSchema[0].VERSIONS, 3)
  })

  it('createTable 失败时透传状态码', async () => {
    active = mockFetch([
      { match: '/t/schema', method: 'PUT', response: { status: 500, text: 'internal error' } },
    ])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'createTable',
      params: { table: 't', columnFamilies: [{ name: 'cf' }] },
    })
    assert.equal(res.body.error?.code, 'QUERY_ERROR')
    assert.match(res.body.error?.message ?? '', /HTTP 500/)
    assert.match(res.body.error?.message ?? '', /internal error/)
  })

  it('deleteTable 用 DELETE 请求 schema', async () => {
    active = mockFetch([{ match: '/t/schema', method: 'DELETE', response: { status: 200, json: {} } }])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'deleteTable',
      params: { table: 't' },
    })
    assert.equal(res.body.ok, true)
    assert.equal(active.calls[0].method, 'DELETE')
  })

  it('deleteTable 未 disable 时错误信息可见', async () => {
    active = mockFetch([
      { match: '/t/schema', method: 'DELETE', response: { status: 503, text: 'TableNotDisabledException' } },
    ])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'deleteTable',
      params: { table: 't' },
    })
    assert.match(res.body.error?.message ?? '', /TableNotDisabledException/)
  })
})

describe('get', () => {
  it('解码单元格并返回统一结构', async () => {
    active = mockFetch([
      {
        match: '/t/user_001',
        response: {
          json: {
            Row: [
              {
                key: toBase64('user_001'),
                Cell: [{ column: toBase64('info:name'), $: toBase64('Alice'), timestamp: 100 }],
              },
            ],
          },
        },
      },
    ])

    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'get',
      params: { table: 't', rowKey: 'user_001' },
    })

    const result = (res.body.data as { result: { rowKey: string; cells: { column: string; value: string }[] } })
      .result
    assert.equal(result.rowKey, 'user_001')
    assert.deepEqual(result.cells[0], { column: 'info:name', value: 'Alice', timestamp: 100 })
  })

  it('404 返回空单元格而非报错', async () => {
    active = mockFetch([{ match: '/t/nope', response: { status: 404, text: '' } }])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'get',
      params: { table: 't', rowKey: 'nope' },
    })
    assert.equal(res.body.ok, true)
    assert.deepEqual((res.body.data as { result: { cells: unknown[] } }).result.cells, [])
  })

  it('columns 追加到 URL', async () => {
    active = mockFetch([{ match: '/t/r1/', response: { json: { Row: [] } } }])
    await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'get',
      params: { table: 't', rowKey: 'r1', columns: ['cf:a', 'cf:b'] },
    })
    assert.match(active.calls[0].url, /\/t\/r1\/cf:a,cf:b$/)
  })
})

describe('scan', () => {
  it('创建 scanner、读取数据并清理', async () => {
    active = mockFetch([
      {
        match: '/t/scanner',
        method: 'PUT',
        response: { status: 201, headers: { Location: 'http://127.0.0.1:8080/t/scanner/abc' } },
      },
      { match: '/t/scanner/abc', method: 'GET', response: { json: scanRows(2) } },
      { match: '/t/scanner/abc', method: 'DELETE', response: { status: 200 } },
    ])

    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'scan',
      params: { table: 't', limit: 10 },
    })

    const result = (res.body.data as { result: { totalRows: number; truncated: boolean } }).result
    assert.equal(result.totalRows, 2)
    assert.equal(result.truncated, false)
    assert.equal(
      active.calls.some((c) => c.method === 'DELETE'),
      true,
      'scanner 应被清理',
    )
  })

  it('返回行数超过 limit 时截断且 truncated 为 true', async () => {
    // 请求 limit=2，服务端多返回 1 条用于判断
    active = mockFetch([
      {
        match: '/t/scanner',
        method: 'PUT',
        response: { status: 201, headers: { Location: 'http://127.0.0.1:8080/t/scanner/abc' } },
      },
      { match: '/t/scanner/abc', method: 'GET', response: { json: scanRows(3) } },
      { match: '/t/scanner/abc', method: 'DELETE', response: { status: 200 } },
    ])

    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'scan',
      params: { table: 't', limit: 2 },
    })

    const result = (res.body.data as { result: { totalRows: number; truncated: boolean } }).result
    assert.equal(result.totalRows, 2, '只返回 limit 条')
    assert.equal(result.truncated, true)
  })

  it('恰好等于 limit 时不标记截断', async () => {
    active = mockFetch([
      {
        match: '/t/scanner',
        method: 'PUT',
        response: { status: 201, headers: { Location: 'http://127.0.0.1:8080/t/scanner/abc' } },
      },
      { match: '/t/scanner/abc', method: 'GET', response: { json: scanRows(2) } },
      { match: '/t/scanner/abc', method: 'DELETE', response: { status: 200 } },
    ])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'scan',
      params: { table: 't', limit: 2 },
    })
    assert.equal((res.body.data as { result: { truncated: boolean } }).result.truncated, false)
  })

  it('204 表示无数据', async () => {
    active = mockFetch([
      {
        match: '/t/scanner',
        method: 'PUT',
        response: { status: 201, headers: { Location: 'http://127.0.0.1:8080/t/scanner/abc' } },
      },
      { match: '/t/scanner/abc', method: 'GET', response: { status: 204 } },
      { match: '/t/scanner/abc', method: 'DELETE', response: { status: 200 } },
    ])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'scan',
      params: { table: 't' },
    })
    const result = (res.body.data as { result: { totalRows: number } }).result
    assert.equal(result.totalRows, 0)
  })

  it('scanner 未返回 Location 时报错', async () => {
    active = mockFetch([{ match: '/t/scanner', method: 'PUT', response: { status: 201 } }])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'scan',
      params: { table: 't' },
    })
    assert.match(res.body.error?.message ?? '', /未返回 Location/)
  })

  it('columns 与行区间被编码进 scanner 请求体', async () => {
    active = mockFetch([
      {
        match: '/t/scanner',
        method: 'PUT',
        response: { status: 201, headers: { Location: 'http://127.0.0.1:8080/t/scanner/abc' } },
      },
      { match: '/t/scanner/abc', method: 'GET', response: { status: 204 } },
      { match: '/t/scanner/abc', method: 'DELETE', response: { status: 200 } },
    ])
    await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'scan',
      params: { table: 't', startRow: 'a', stopRow: 'z', columns: ['cf:a'], limit: 5 },
    })

    const body = JSON.parse(active.calls[0].body ?? '{}')
    assert.equal(body.batch, 6, 'batch 比 limit 多 1')
    assert.equal(Buffer.from(body.startRow, 'base64').toString(), 'a')
    assert.equal(Buffer.from(body.endRow, 'base64').toString(), 'z')
    assert.deepEqual(
      (body.column as string[]).map((c) => Buffer.from(c, 'base64').toString()),
      ['cf:a'],
    )
  })
})

describe('put 与 delete', () => {
  it('put 编码 rowKey 与单元格', async () => {
    active = mockFetch([{ match: '/t/r1', method: 'PUT', response: { status: 200, json: {} } }])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'put',
      params: { table: 't', rowKey: 'r1', cells: [{ column: 'cf:a', value: 'v1' }] },
    })

    assert.equal(res.body.ok, true)
    const body = JSON.parse(active.calls[0].body ?? '{}')
    assert.equal(Buffer.from(body.Row[0].key, 'base64').toString(), 'r1')
    assert.equal(Buffer.from(body.Row[0].Cell[0].$, 'base64').toString(), 'v1')
  })

  it('delete 支持列级删除', async () => {
    active = mockFetch([{ match: '/t/r1/cf:a', method: 'DELETE', response: { status: 200, json: {} } }])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'delete',
      params: { table: 't', rowKey: 'r1', columns: ['cf:a'] },
    })
    assert.equal(res.body.ok, true)
    assert.match(active.calls[0].url, /\/t\/r1\/cf:a$/)
  })
})

describe('错误处理与校验', () => {
  it('连接失败翻译为 CONNECTION_ERROR', async () => {
    active = mockFetch([{ match: '/status/cluster', response: { throws: new Error('ECONNREFUSED') } }])
    const res = await postJson(app, '/api/hbase/action', { connection: conn, action: 'clusterStatus' })
    assert.equal(res.body.error?.code, 'CONNECTION_ERROR')
  })

  it('超时翻译为 QUERY_TIMEOUT', async () => {
    active = mockFetch([{ match: '/status/cluster', response: { throws: new Error('operation timed out') } }])
    const res = await postJson(app, '/api/hbase/action', { connection: conn, action: 'clusterStatus' })
    assert.equal(res.status, 408)
    assert.equal(res.body.error?.code, 'QUERY_TIMEOUT')
  })

  it('未知 action 在校验层被拒绝', async () => {
    active = mockFetch([])
    const res = await postJson(app, '/api/hbase/action', { connection: conn, action: 'compact' })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(active.calls.length, 0)
  })

  it('缺 params.table 时不发请求', async () => {
    active = mockFetch([])
    const res = await postJson(app, '/api/hbase/action', { connection: conn, action: 'tableSchema', params: {} })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.details?.[0].field, 'params.table')
    assert.equal(active.calls.length, 0)
  })

  it('put 的列名缺冒号被拒绝', async () => {
    active = mockFetch([])
    const res = await postJson(app, '/api/hbase/action', {
      connection: conn,
      action: 'put',
      params: { table: 't', rowKey: 'r', cells: [{ column: 'name', value: 'v' }] },
    })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(active.calls.length, 0)
  })
})

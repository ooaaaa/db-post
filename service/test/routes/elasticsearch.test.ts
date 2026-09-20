/**
 * Elasticsearch 路由单测
 * 用 mock fetch 验证请求构造与响应翻译
 */

import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  elasticsearchRoutes,
  buildEsUrl,
  buildEsHeaders,
  extractEsError,
} from '../../src/routes/elasticsearch.js'
import { mockFetch, type FetchMock } from '../helpers/mock-fetch.js'
import { mountRoute, postJson } from '../helpers/app.js'

const app = mountRoute('/api/elasticsearch', elasticsearchRoutes)
const conn = { url: 'http://127.0.0.1:9200' }

let active: FetchMock | null = null

afterEach(() => {
  active?.restore()
  active = null
})

describe('buildEsUrl', () => {
  it('拼接基础路径与 path', () => {
    assert.equal(buildEsUrl('http://h:9200', '/_cluster/health'), 'http://h:9200/_cluster/health')
  })

  it('base 末尾斜杠被去除', () => {
    assert.equal(buildEsUrl('http://h:9200/', '/a'), 'http://h:9200/a')
  })

  it('path 缺少前导斜杠时补上', () => {
    assert.equal(buildEsUrl('http://h:9200', 'a/_search'), 'http://h:9200/a/_search')
  })

  it('两侧都有斜杠时不重复', () => {
    assert.equal(buildEsUrl('http://h:9200/', '/a'), 'http://h:9200/a')
  })
})

describe('buildEsHeaders', () => {
  it('apiKey 优先于用户名密码', () => {
    const headers = buildEsHeaders({ url: 'http://h', apiKey: 'K', username: 'u', password: 'p' }, false)
    assert.equal(headers['Authorization'], 'ApiKey K')
  })

  it('用户名密码生成 Basic 认证', () => {
    const headers = buildEsHeaders({ url: 'http://h', username: 'u', password: 'p' }, false)
    assert.equal(headers['Authorization'], `Basic ${Buffer.from('u:p').toString('base64')}`)
  })

  it('空密码也生成 Basic 认证', () => {
    const headers = buildEsHeaders({ url: 'http://h', username: 'u', password: '' }, false)
    assert.equal(headers['Authorization'], `Basic ${Buffer.from('u:').toString('base64')}`)
  })

  it('无凭据时不含 Authorization', () => {
    const headers = buildEsHeaders({ url: 'http://h' }, false)
    assert.equal('Authorization' in headers, false)
  })

  it('NDJSON 模式使用对应 Content-Type', () => {
    assert.equal(buildEsHeaders({ url: 'http://h' }, true)['Content-Type'], 'application/x-ndjson')
    assert.equal(buildEsHeaders({ url: 'http://h' }, false)['Content-Type'], 'application/json')
  })
})

describe('extractEsError', () => {
  it('取 error.reason', () => {
    assert.equal(extractEsError({ error: { reason: '索引不存在' } }, 404), '索引不存在')
  })

  it('无 reason 时取 error.type', () => {
    assert.equal(extractEsError({ error: { type: 'index_not_found_exception' } }, 404), 'index_not_found_exception')
  })

  it('error 为字符串时直接返回', () => {
    assert.equal(extractEsError({ error: 'boom' }, 500), 'boom')
  })

  it('无法提取时回退到状态码描述', () => {
    assert.equal(extractEsError({}, 503), 'ES 返回 HTTP 503')
    assert.equal(extractEsError('plain text', 500), 'ES 返回 HTTP 500')
  })
})

describe('POST /api/elasticsearch/request', () => {
  it('GET 请求不带 body', async () => {
    active = mockFetch([{ match: '_cluster/health', response: { json: { status: 'green' } } }])
    const res = await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'GET',
      path: '/_cluster/health',
    })

    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true)
    assert.equal(active.calls[0].method, 'GET')
    assert.equal(active.calls[0].body, null)
    assert.deepEqual((res.body.data as { result: unknown }).result, { status: 'green' })
  })

  it('POST 请求序列化 JSON body', async () => {
    active = mockFetch([{ match: '_search', response: { json: { hits: { total: 0 } } } }])
    await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'POST',
      path: '/idx/_search',
      body: { query: { match_all: {} } },
    })

    assert.equal(active.calls[0].body, '{"query":{"match_all":{}}}')
    assert.equal(active.calls[0].headers['content-type'], 'application/json')
  })

  it('字符串 body 按 NDJSON 透传', async () => {
    active = mockFetch([{ match: '_bulk', response: { json: { errors: false } } }])
    const ndjson = '{"index":{"_id":"1"}}\n{"a":1}\n'
    await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'POST',
      path: '/idx/_bulk',
      body: ndjson,
    })

    assert.equal(active.calls[0].body, ndjson, 'NDJSON 不应被再次序列化')
    assert.equal(active.calls[0].headers['content-type'], 'application/x-ndjson')
  })

  it('body 为 null 时不发送请求体', async () => {
    active = mockFetch([{ match: '/idx', response: { json: {} } }])
    await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'PUT',
      path: '/idx',
      body: null,
    })
    assert.equal(active.calls[0].body, null)
  })

  it('method 小写被归一化', async () => {
    active = mockFetch([{ match: '/idx', response: { json: {} } }])
    await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'delete',
      path: '/idx',
    })
    assert.equal(active.calls[0].method, 'DELETE')
  })

  it('携带 apiKey 认证头', async () => {
    active = mockFetch([{ match: '/', response: { json: {} } }])
    await postJson(app, '/api/elasticsearch/request', {
      connection: { url: 'http://h:9200', apiKey: 'SECRET' },
      method: 'GET',
      path: '/',
    })
    assert.equal(active.calls[0].headers['authorization'], 'ApiKey SECRET')
  })

  it('ES 返回 404 翻译为 QUERY_ERROR', async () => {
    active = mockFetch([
      {
        match: '/missing',
        response: { status: 404, json: { error: { reason: 'no such index', type: 'index_not_found_exception' } } },
      },
    ])
    const res = await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'GET',
      path: '/missing',
    })

    assert.equal(res.status, 400)
    assert.equal(res.body.ok, false)
    assert.equal(res.body.error?.code, 'QUERY_ERROR')
    assert.equal(res.body.error?.message, 'no such index')
    assert.equal(res.body.error?.statusCode, 404)
  })

  it('网络失败翻译为 CONNECTION_ERROR', async () => {
    active = mockFetch([{ match: '/', response: { throws: new Error('fetch failed') } }])
    const res = await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'GET',
      path: '/',
    })
    assert.equal(res.body.error?.code, 'CONNECTION_ERROR')
  })

  it('超时翻译为 QUERY_TIMEOUT 且 HTTP 408', async () => {
    active = mockFetch([{ match: '/', response: { throws: new Error('The operation timed out') } }])
    const res = await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'GET',
      path: '/',
    })
    assert.equal(res.status, 408)
    assert.equal(res.body.error?.code, 'QUERY_TIMEOUT')
  })

  it('非 JSON 响应作为文本返回', async () => {
    active = mockFetch([{ match: '/_cat/indices', response: { text: 'green open idx' } }])
    const res = await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'GET',
      path: '/_cat/indices',
    })
    assert.equal((res.body.data as { result: string }).result, 'green open idx')
  })

  it('校验失败不发起请求', async () => {
    active = mockFetch([])
    const res = await postJson(app, '/api/elasticsearch/request', { connection: conn, method: 'GET' })
    assert.equal(res.status, 400)
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.details?.[0].field, 'path')
    assert.equal(active.calls.length, 0)
  })

  it('不支持的 method 被拒绝', async () => {
    active = mockFetch([])
    const res = await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'PATCH',
      path: '/a',
    })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(active.calls.length, 0)
  })

  it('非法 JSON 请求体返回固定提示', async () => {
    active = mockFetch([])
    const res = await postJson(app, '/api/elasticsearch/request', '{not json')
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.message, '请求体必须是合法的 JSON')
  })

  it('响应含 duration 字段', async () => {
    active = mockFetch([{ match: '/', response: { json: {} } }])
    const res = await postJson(app, '/api/elasticsearch/request', {
      connection: conn,
      method: 'GET',
      path: '/',
    })
    assert.equal(typeof (res.body.data as { duration: number }).duration, 'number')
  })
})

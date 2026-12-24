/**
 * HBase 编解码单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  toBase64,
  fromBase64,
  parseRowResponse,
  parseScanResponse,
  buildPutBody,
  buildTableSchema,
  buildRowPath,
  buildScannerBody,
  qualifiedTable,
} from '../../src/lib/hbase-codec.js'

/** 构造 HBase REST 风格的 Cell */
function cell(column: string, value: string, timestamp = 1725753600000) {
  return { column: toBase64(column), $: toBase64(value), timestamp }
}

describe('Base64 编解码', () => {
  it('往返一致', () => {
    assert.equal(fromBase64(toBase64('info:name')), 'info:name')
  })

  it('中文往返一致', () => {
    assert.equal(fromBase64(toBase64('用户名')), '用户名')
  })

  it('空串往返一致', () => {
    assert.equal(fromBase64(toBase64('')), '')
  })

  it('非字符串输入返回空串', () => {
    assert.equal(fromBase64(undefined), '')
    assert.equal(fromBase64(123), '')
    assert.equal(fromBase64(null), '')
  })
})

describe('parseRowResponse', () => {
  it('解析单行多单元格', () => {
    const data = {
      Row: [{ key: toBase64('user_001'), Cell: [cell('info:name', 'Alice'), cell('info:age', '30')] }],
    }
    const row = parseRowResponse(data, 'user_001')
    assert.equal(row.rowKey, 'user_001')
    assert.equal(row.cells.length, 2)
    assert.deepEqual(
      row.cells.map((c) => [c.column, c.value]),
      [
        ['info:name', 'Alice'],
        ['info:age', '30'],
      ],
    )
    assert.equal(row.cells[0].timestamp, 1725753600000)
  })

  it('无 Row 时返回空单元格', () => {
    assert.deepEqual(parseRowResponse({}, 'r'), { rowKey: 'r', cells: [] })
  })

  it('Row 为空数组时返回空单元格', () => {
    assert.deepEqual(parseRowResponse({ Row: [] }, 'r'), { rowKey: 'r', cells: [] })
  })

  it('缺 Cell 字段时返回空单元格', () => {
    assert.deepEqual(parseRowResponse({ Row: [{ key: toBase64('r') }] }, 'r').cells, [])
  })

  it('timestamp 缺失时归零', () => {
    const data = { Row: [{ key: toBase64('r'), Cell: [{ column: toBase64('a:b'), $: toBase64('v') }] }] }
    assert.equal(parseRowResponse(data, 'r').cells[0].timestamp, 0)
  })

  it('null 输入不抛错', () => {
    assert.deepEqual(parseRowResponse(null, 'r').cells, [])
  })

  it('字符串输入不抛错', () => {
    assert.deepEqual(parseRowResponse('oops', 'r').cells, [])
  })
})

describe('parseScanResponse', () => {
  it('解析多行', () => {
    const data = {
      Row: [
        { key: toBase64('r1'), Cell: [cell('cf:a', 'v1')] },
        { key: toBase64('r2'), Cell: [cell('cf:a', 'v2')] },
      ],
    }
    const result = parseScanResponse(data, false)
    assert.equal(result.totalRows, 2)
    assert.deepEqual(
      result.rows.map((r) => r.rowKey),
      ['r1', 'r2'],
    )
    assert.equal(result.truncated, false)
  })

  it('truncated 由调用方传入而非猜测', () => {
    const data = { Row: [{ key: toBase64('r1'), Cell: [] }] }
    assert.equal(parseScanResponse(data, true).truncated, true)
    assert.equal(parseScanResponse(data, false).truncated, false)
  })

  it('空响应返回空行', () => {
    const result = parseScanResponse({}, false)
    assert.equal(result.totalRows, 0)
    assert.deepEqual(result.rows, [])
  })

  it('rowKey 与单元格值都被解码', () => {
    const data = { Row: [{ key: toBase64('用户1'), Cell: [cell('信息:名字', '张三')] }] }
    const result = parseScanResponse(data, false)
    assert.equal(result.rows[0].rowKey, '用户1')
    assert.equal(result.rows[0].cells[0].column, '信息:名字')
    assert.equal(result.rows[0].cells[0].value, '张三')
  })
})

describe('buildPutBody', () => {
  it('rowKey 与单元格都被 Base64 编码', () => {
    const body = buildPutBody('user_001', [{ column: 'info:name', value: 'Alice' }]) as {
      Row: { key: string; Cell: { column: string; $: string }[] }[]
    }
    assert.equal(fromBase64(body.Row[0].key), 'user_001')
    assert.equal(fromBase64(body.Row[0].Cell[0].column), 'info:name')
    assert.equal(fromBase64(body.Row[0].Cell[0].$), 'Alice')
  })

  it('支持多个单元格', () => {
    const body = buildPutBody('r', [
      { column: 'a:1', value: 'v1' },
      { column: 'a:2', value: 'v2' },
    ]) as { Row: { Cell: unknown[] }[] }
    assert.equal(body.Row[0].Cell.length, 2)
  })

  it('空值被正确编码', () => {
    const body = buildPutBody('r', [{ column: 'a:b', value: '' }]) as {
      Row: { Cell: { $: string }[] }[]
    }
    assert.equal(fromBase64(body.Row[0].Cell[0].$), '')
  })
})

describe('buildTableSchema', () => {
  it('maxVersions 缺省为 1', () => {
    const schema = buildTableSchema('t', [{ name: 'cf1' }]) as {
      name: string
      ColumnSchema: { name: string; VERSIONS: number }[]
    }
    assert.equal(schema.name, 't')
    assert.equal(schema.ColumnSchema[0].VERSIONS, 1)
  })

  it('显式 maxVersions 被保留', () => {
    const schema = buildTableSchema('t', [{ name: 'cf1', maxVersions: 5 }]) as {
      ColumnSchema: { VERSIONS: number }[]
    }
    assert.equal(schema.ColumnSchema[0].VERSIONS, 5)
  })

  it('多个列族都被包含', () => {
    const schema = buildTableSchema('t', [{ name: 'a' }, { name: 'b' }]) as { ColumnSchema: unknown[] }
    assert.equal(schema.ColumnSchema.length, 2)
  })
})

describe('buildRowPath', () => {
  it('无 columns 时只含表与行键', () => {
    assert.equal(buildRowPath('http://h:8080', 't', 'r1'), 'http://h:8080/t/r1')
  })

  it('有 columns 时追加列过滤段', () => {
    assert.equal(
      buildRowPath('http://h:8080', 't', 'r1', ['cf:a', 'cf:b']),
      'http://h:8080/t/r1/cf:a,cf:b',
    )
  })

  it('空 columns 数组等同于不传', () => {
    assert.equal(buildRowPath('http://h:8080', 't', 'r1', []), 'http://h:8080/t/r1')
  })

  it('行键被 URL 编码', () => {
    assert.equal(buildRowPath('http://h', 't', 'a/b'), 'http://h/t/a%2Fb')
  })
})

describe('buildScannerBody', () => {
  it('batch 比 limit 多 1 用于判断截断', () => {
    const body = buildScannerBody({ limit: 100 }) as { batch: number }
    assert.equal(body.batch, 101)
  })

  it('行区间被 Base64 编码', () => {
    const body = buildScannerBody({ limit: 10, startRow: 'a', stopRow: 'z' }) as {
      startRow: string
      endRow: string
    }
    assert.equal(fromBase64(body.startRow), 'a')
    assert.equal(fromBase64(body.endRow), 'z')
  })

  it('未指定行区间时不含对应字段', () => {
    const body = buildScannerBody({ limit: 10 }) as Record<string, unknown>
    assert.equal('startRow' in body, false)
    assert.equal('endRow' in body, false)
  })

  it('columns 被 Base64 编码为数组', () => {
    const body = buildScannerBody({ limit: 10, columns: ['cf:a', 'cf:b'] }) as { column: string[] }
    assert.deepEqual(body.column.map(fromBase64), ['cf:a', 'cf:b'])
  })

  it('空 columns 数组不产生 column 字段', () => {
    const body = buildScannerBody({ limit: 10, columns: [] }) as Record<string, unknown>
    assert.equal('column' in body, false)
  })

  it('startRow 为空串时仍被编码', () => {
    const body = buildScannerBody({ limit: 10, startRow: '' }) as { startRow: string }
    assert.equal(body.startRow, '')
  })
})

describe('qualifiedTable', () => {
  it('未指定命名空间时返回原表名', () => {
    assert.equal(qualifiedTable(undefined, 'users'), 'users')
  })

  it('指定命名空间时拼接为 namespace:table', () => {
    assert.equal(qualifiedTable('app', 'users'), 'app:users')
  })
})

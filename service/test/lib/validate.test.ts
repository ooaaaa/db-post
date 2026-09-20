/**
 * lib/validate.ts 单测
 * 校验 zod 错误到 details 结构的转换
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { validate, toDetails, parseBody } from '../../src/lib/validate.js'

describe('validate()', () => {
  const schema = z.object({
    name: z.string().min(1, '必填字段'),
    age: z.number().int('必须是整数'),
  })

  it('合法输入返回 success 与解析后的数据', () => {
    const result = validate(schema, { name: 'a', age: 1 })
    assert.equal(result.success, true)
    if (result.success) assert.deepEqual(result.data, { name: 'a', age: 1 })
  })

  it('缺字段时给出对应 field', () => {
    const result = validate(schema, { age: 1 })
    assert.equal(result.success, false)
    if (!result.success) {
      assert.equal(result.details.length, 1)
      assert.equal(result.details[0].field, 'name')
    }
  })

  it('多个字段错误时全部返回', () => {
    const result = validate(schema, {})
    assert.equal(result.success, false)
    if (!result.success) {
      assert.deepEqual(
        result.details.map((d) => d.field).sort(),
        ['age', 'name'],
      )
    }
  })

  it('自定义错误信息被保留', () => {
    const result = validate(schema, { name: 'a', age: 1.5 })
    assert.equal(result.success, false)
    if (!result.success) assert.equal(result.details[0].message, '必须是整数')
  })
})

describe('toDetails() 字段路径格式', () => {
  it('嵌套对象用点号连接', () => {
    const schema = z.object({ connection: z.object({ host: z.string() }) })
    const result = schema.safeParse({ connection: {} })
    assert.equal(result.success, false)
    if (!result.success) {
      assert.equal(toDetails(result.error)[0].field, 'connection.host')
    }
  })

  it('数组下标用方括号', () => {
    const schema = z.object({ cells: z.array(z.object({ column: z.string() })) })
    const result = schema.safeParse({ cells: [{ column: 'a' }, {}] })
    assert.equal(result.success, false)
    if (!result.success) {
      assert.equal(toDetails(result.error)[0].field, 'cells[1].column')
    }
  })

  it('根级错误用 (root) 表示', () => {
    const schema = z.object({ a: z.string() }).refine(() => false, { message: '整体校验失败' })
    const result = schema.safeParse({ a: 'x' })
    assert.equal(result.success, false)
    if (!result.success) {
      assert.equal(toDetails(result.error)[0].field, '(root)')
    }
  })
})

describe('parseBody()', () => {
  const schema = z.object({ n: z.number() })

  it('JSON 解析失败返回固定提示且无 details', async () => {
    const result = await parseBody(() => Promise.reject(new Error('bad json')), schema)
    assert.equal(result.success, false)
    if (!result.success) {
      assert.equal(result.message, '请求体必须是合法的 JSON')
      assert.equal(result.details, undefined)
    }
  })

  it('校验失败返回 details', async () => {
    const result = await parseBody(() => Promise.resolve({ n: 'x' }), schema)
    assert.equal(result.success, false)
    if (!result.success) {
      assert.equal(result.message, '请求参数校验失败')
      assert.equal(result.details?.[0].field, 'n')
    }
  })

  it('合法输入返回数据', async () => {
    const result = await parseBody(() => Promise.resolve({ n: 5 }), schema)
    assert.equal(result.success, true)
    if (result.success) assert.deepEqual(result.data, { n: 5 })
  })
})

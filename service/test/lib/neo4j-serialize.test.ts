/**
 * Neo4j 值序列化单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { serializeNeo4jValue } from '../../src/lib/neo4j-serialize.js'

/** 构造 Neo4j Integer 的 low/high 表示 */
function int64(value: bigint): { low: number; high: number } {
  const low = Number(BigInt.asIntN(32, value))
  const high = Number(BigInt.asIntN(32, value >> 32n))
  return { low, high }
}

describe('基础类型', () => {
  it('null 与 undefined 都转为 null', () => {
    assert.equal(serializeNeo4jValue(null), null)
    assert.equal(serializeNeo4jValue(undefined), null)
  })

  it('字符串、数字、布尔原样返回', () => {
    assert.equal(serializeNeo4jValue('a'), 'a')
    assert.equal(serializeNeo4jValue(1.5), 1.5)
    assert.equal(serializeNeo4jValue(true), true)
  })

  it('数组递归处理', () => {
    assert.deepEqual(serializeNeo4jValue([1, 'a', null]), [1, 'a', null])
  })
})

describe('Neo4j Integer', () => {
  it('小正整数转 number', () => {
    assert.equal(serializeNeo4jValue(int64(42n)), 42)
  })

  it('零转 number', () => {
    assert.equal(serializeNeo4jValue(int64(0n)), 0)
  })

  it('负整数转 number', () => {
    assert.equal(serializeNeo4jValue(int64(-42n)), -42)
  })

  it('大负整数转 number', () => {
    assert.equal(serializeNeo4jValue(int64(-4294967296n)), -4294967296)
  })

  it('超过 32 位但在安全范围内转 number', () => {
    assert.equal(serializeNeo4jValue(int64(4294967296n)), 4294967296)
  })

  it('MAX_SAFE_INTEGER 边界转 number', () => {
    assert.equal(serializeNeo4jValue(int64(9007199254740991n)), 9007199254740991)
  })

  it('超出安全范围转字符串且不丢精度', () => {
    assert.equal(serializeNeo4jValue(int64(9007199254740993n)), '9007199254740993')
  })

  it('超出安全范围的负数转字符串', () => {
    assert.equal(serializeNeo4jValue(int64(-9007199254740993n)), '-9007199254740993')
  })
})

describe('Node', () => {
  it('展开为 _id、_labels 与属性', () => {
    const node = {
      identity: int64(7n),
      labels: ['Person'],
      properties: { name: 'Alice', age: int64(30n) },
    }
    assert.deepEqual(serializeNeo4jValue(node), {
      _id: 7,
      _labels: ['Person'],
      name: 'Alice',
      age: 30,
    })
  })

  it('属性中的嵌套数组被递归处理', () => {
    const node = { identity: int64(1n), labels: [], properties: { tags: [int64(1n), int64(2n)] } }
    assert.deepEqual(serializeNeo4jValue(node), { _id: 1, _labels: [], tags: [1, 2] })
  })

  it('空属性节点', () => {
    const node = { identity: int64(0n), labels: ['X'], properties: {} }
    assert.deepEqual(serializeNeo4jValue(node), { _id: 0, _labels: ['X'] })
  })
})

describe('Relationship', () => {
  it('展开为 _id、_type、起止节点与属性', () => {
    const rel = {
      identity: int64(9n),
      type: 'KNOWS',
      start: int64(1n),
      end: int64(2n),
      properties: { since: int64(2020n) },
    }
    assert.deepEqual(serializeNeo4jValue(rel), {
      _id: 9,
      _type: 'KNOWS',
      _startId: 1,
      _endId: 2,
      since: 2020,
    })
  })
})

describe('Path', () => {
  it('展开为 nodes 与 relationships', () => {
    const nodeA = { identity: int64(1n), labels: ['A'], properties: {} }
    const nodeB = { identity: int64(2n), labels: ['B'], properties: {} }
    const rel = { identity: int64(3n), type: 'R', start: int64(1n), end: int64(2n), properties: {} }
    const path = { segments: [{ start: nodeA, relationship: rel, end: nodeB }] }

    const result = serializeNeo4jValue(path) as { nodes: unknown[]; relationships: unknown[] }
    assert.equal(result.nodes.length, 2, '单段路径含起止两个节点')
    assert.equal(result.relationships.length, 1)
    assert.deepEqual(result.nodes[0], { _id: 1, _labels: ['A'] })
    assert.deepEqual(result.nodes[1], { _id: 2, _labels: ['B'] })
  })

  it('两段路径含三个节点', () => {
    const n = (id: bigint) => ({ identity: int64(id), labels: [], properties: {} })
    const r = (id: bigint) => ({ identity: int64(id), type: 'R', start: int64(0n), end: int64(0n), properties: {} })
    const path = {
      segments: [
        { start: n(1n), relationship: r(10n), end: n(2n) },
        { start: n(2n), relationship: r(11n), end: n(3n) },
      ],
    }
    const result = serializeNeo4jValue(path) as { nodes: unknown[]; relationships: unknown[] }
    assert.equal(result.nodes.length, 3)
    assert.equal(result.relationships.length, 2)
  })

  it('空路径返回空数组', () => {
    const result = serializeNeo4jValue({ segments: [] }) as { nodes: unknown[]; relationships: unknown[] }
    assert.deepEqual(result, { nodes: [], relationships: [] })
  })
})

describe('普通对象', () => {
  it('字段被递归序列化', () => {
    assert.deepEqual(serializeNeo4jValue({ x: int64(5n), y: 'a' }), { x: 5, y: 'a' })
  })

  it('嵌套对象被递归处理', () => {
    assert.deepEqual(serializeNeo4jValue({ a: { b: int64(1n) } }), { a: { b: 1 } })
  })
})

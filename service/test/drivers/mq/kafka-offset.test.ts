/**
 * Kafka offset 计算单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  computePeekOffset,
  computePullRange,
  clampCount,
  findPartition,
  isEmptyPartition,
} from '../../../src/drivers/mq/kafka-offset.js'

describe('computePeekOffset', () => {
  it('从高水位回退 count 条', () => {
    assert.equal(computePeekOffset('0', '100', 10), '90')
  })

  it('不早于低水位', () => {
    assert.equal(computePeekOffset('50', '55', 10), '50')
  })

  it('区间恰好等于 count 时返回低水位', () => {
    assert.equal(computePeekOffset('0', '10', 10), '0')
  })

  it('空分区返回低水位', () => {
    assert.equal(computePeekOffset('7', '7', 5), '7')
  })

  it('超大 offset 不丢精度', () => {
    assert.equal(computePeekOffset('0', '9007199254740993', 1), '9007199254740992')
  })
})

describe('computePullRange', () => {
  it('普通区间按 count 计算终点', () => {
    assert.deepEqual(computePullRange('0', '100', '10', 5), { start: '10', end: '15', count: 5 })
  })

  it('终点被高水位裁剪', () => {
    assert.deepEqual(computePullRange('0', '100', '98', 10), { start: '98', end: '100', count: 2 })
  })

  it('起点低于低水位时被提升', () => {
    assert.deepEqual(computePullRange('50', '100', '0', 10), { start: '50', end: '60', count: 10 })
  })

  it('起点高于高水位时被压到高水位，count 为 0', () => {
    assert.deepEqual(computePullRange('0', '100', '200', 10), { start: '100', end: '100', count: 0 })
  })

  it('空分区 count 为 0', () => {
    assert.deepEqual(computePullRange('5', '5', '5', 10), { start: '5', end: '5', count: 0 })
  })

  it('起点正好在高水位时 count 为 0', () => {
    assert.equal(computePullRange('0', '10', '10', 5).count, 0)
  })

  it('超大 offset 不丢精度', () => {
    const range = computePullRange('0', '9007199254740995', '9007199254740993', 2)
    assert.equal(range.start, '9007199254740993')
    assert.equal(range.end, '9007199254740995')
    assert.equal(range.count, 2)
  })
})

describe('clampCount', () => {
  it('默认返回 10', () => {
    assert.equal(clampCount(undefined), 10)
    assert.equal(clampCount(null), 10)
    assert.equal(clampCount('abc'), 10)
  })

  it('小于 1 时回退默认值', () => {
    assert.equal(clampCount(0), 10)
    assert.equal(clampCount(-5), 10)
  })

  it('超过上限时被截断', () => {
    assert.equal(clampCount(500), 100)
    assert.equal(clampCount(500, 50), 50)
  })

  it('小数向下取整', () => {
    assert.equal(clampCount(7.9), 7)
  })

  it('字符串数字可用', () => {
    assert.equal(clampCount('25'), 25)
  })
})

describe('findPartition 与 isEmptyPartition', () => {
  const offsets = [
    { partition: 0, low: '0', high: '10' },
    { partition: 1, low: '5', high: '5' },
  ]

  it('按分区号查找', () => {
    assert.equal(findPartition(offsets, 1)?.low, '5')
  })

  it('不存在时返回 undefined', () => {
    assert.equal(findPartition(offsets, 9), undefined)
  })

  it('低水位等于高水位为空分区', () => {
    assert.equal(isEmptyPartition(offsets[1]), true)
  })

  it('有消息时不为空', () => {
    assert.equal(isEmptyPartition(offsets[0]), false)
  })
})

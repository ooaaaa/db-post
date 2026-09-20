/**
 * RocketMQ 消息编解码单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  decodeMessages,
  decodeSingleMessage,
  parseProperties,
  stringifyProperties,
  buildMsgId,
  parseCommitLogOffsetFromMsgId,
} from '../../../src/drivers/mq/rocketmq/message-codec.js'
import { buildMessage } from '../../helpers/rocketmq-message.js'

describe('parseProperties / stringifyProperties', () => {
  it('往返一致', () => {
    const props = { KEYS: 'order-001', TAGS: 'paid', custom: 'v' }
    assert.deepEqual(parseProperties(stringifyProperties(props)), props)
  })

  it('空对象往返为空', () => {
    assert.deepEqual(parseProperties(stringifyProperties({})), {})
  })

  it('空字符串解析为空对象', () => {
    assert.deepEqual(parseProperties(''), {})
  })

  it('值中含空格与中文', () => {
    const props = { desc: '订单 已支付' }
    assert.deepEqual(parseProperties(stringifyProperties(props)), props)
  })

  it('缺少分隔符的片段被跳过', () => {
    // \u0002 是属性分隔符，第二段没有键值分隔符
    assert.deepEqual(parseProperties('a\u00011\u0002bad\u0002'), { a: '1' })
  })

  it('值为空串时保留键', () => {
    assert.deepEqual(parseProperties('a\u0001\u0002'), { a: '' })
  })
})

describe('buildMsgId 与 parseCommitLogOffsetFromMsgId', () => {
  it('IPv4 地址生成 32 字符的 msgId', () => {
    const msgId = buildMsgId(Buffer.from([127, 0, 0, 1]), 10911, 12345n)
    assert.equal(msgId.length, 32)
    assert.equal(msgId, msgId.toUpperCase())
  })

  it('offset 可从 msgId 反解', () => {
    const msgId = buildMsgId(Buffer.from([127, 0, 0, 1]), 10911, 987654321n)
    assert.equal(parseCommitLogOffsetFromMsgId(msgId), 987654321n)
  })

  it('IPv6 地址往返一致', () => {
    const msgId = buildMsgId(Buffer.alloc(16), 10911, 42n)
    assert.equal(msgId.length, 56)
    assert.equal(parseCommitLogOffsetFromMsgId(msgId), 42n)
  })

  it('offset 为 0 时可反解', () => {
    const msgId = buildMsgId(Buffer.from([127, 0, 0, 1]), 10911, 0n)
    assert.equal(parseCommitLogOffsetFromMsgId(msgId), 0n)
  })

  it('非十六进制字符串返回 null', () => {
    assert.equal(parseCommitLogOffsetFromMsgId('not-hex'), null)
  })

  it('长度不符返回 null', () => {
    assert.equal(parseCommitLogOffsetFromMsgId('ABCD'), null)
  })
})

describe('decodeSingleMessage', () => {
  it('解析基本字段', () => {
    const buf = buildMessage({
      topic: 'OrderTopic',
      body: '{"orderId":"order-001"}',
      queueId: 3,
      queueOffset: 1024n,
      commitLogOffset: 99999n,
      bornTimestamp: 1725753612345,
      storeTimestamp: 1725753612400,
      reconsumeTimes: 2,
      properties: { KEYS: 'order-001', TAGS: 'paid' },
    })

    const msg = decodeSingleMessage(buf)
    assert.ok(msg, '应解析成功')
    assert.equal(msg.topic, 'OrderTopic')
    assert.equal(msg.partition, 3)
    assert.equal(msg.offset, '1024')
    assert.equal(msg.commitLogOffset, '99999')
    assert.equal(msg.value, '{"orderId":"order-001"}')
    assert.equal(msg.timestamp, 1725753612345)
    assert.equal(msg.storeTimestamp, 1725753612400)
    assert.equal(msg.reconsumeTimes, 2)
    assert.equal(msg.key, 'order-001')
    assert.equal(msg.tag, 'paid')
    assert.deepEqual(msg.headers, { KEYS: 'order-001', TAGS: 'paid' })
  })

  it('无属性时 key 与 tag 为 null', () => {
    const msg = decodeSingleMessage(buildMessage({ topic: 't', body: 'x' }))
    assert.ok(msg)
    assert.equal(msg.key, null)
    assert.equal(msg.tag, null)
    assert.deepEqual(msg.headers, {})
  })

  it('空消息体时 value 为 null', () => {
    const msg = decodeSingleMessage(buildMessage({ topic: 't', body: '' }))
    assert.ok(msg)
    assert.equal(msg.value, null)
  })

  it('UNIQ_KEY 优先作为 msgId', () => {
    const msg = decodeSingleMessage(
      buildMessage({ topic: 't', body: 'x', properties: { UNIQ_KEY: 'MY-UNIQ-ID' } }),
    )
    assert.ok(msg)
    assert.equal(msg.msgId, 'MY-UNIQ-ID')
  })

  it('无 UNIQ_KEY 时由 storeHost 与 offset 生成 msgId', () => {
    const msg = decodeSingleMessage(buildMessage({ topic: 't', body: 'x', commitLogOffset: 555n }))
    assert.ok(msg)
    assert.ok(msg.msgId)
    assert.equal(parseCommitLogOffsetFromMsgId(msg.msgId), 555n)
  })

  it('IPv6 的 bornHost 不影响后续字段偏移', () => {
    const msg = decodeSingleMessage(
      buildMessage({ topic: 'IPv6Topic', body: 'body-v6', bornHostV6: true, queueId: 7 }),
    )
    assert.ok(msg)
    assert.equal(msg.topic, 'IPv6Topic')
    assert.equal(msg.value, 'body-v6')
    assert.equal(msg.partition, 7)
  })

  it('IPv6 的 storeHost 不影响后续字段偏移', () => {
    const msg = decodeSingleMessage(
      buildMessage({ topic: 'T6', body: 'b6', storeHostV6: true, reconsumeTimes: 5 }),
    )
    assert.ok(msg)
    assert.equal(msg.topic, 'T6')
    assert.equal(msg.value, 'b6')
    assert.equal(msg.reconsumeTimes, 5)
  })

  it('中文消息体正确解码', () => {
    const msg = decodeSingleMessage(buildMessage({ topic: '订单', body: '你好 RocketMQ' }))
    assert.ok(msg)
    assert.equal(msg.topic, '订单')
    assert.equal(msg.value, '你好 RocketMQ')
  })

  it('字节被截断时返回 null 而非抛错', () => {
    const buf = buildMessage({ topic: 't', body: 'x' })
    assert.equal(decodeSingleMessage(buf.subarray(0, 20)), null)
  })

  it('大 offset 以字符串返回不丢精度', () => {
    const big = 9007199254740993n
    const msg = decodeSingleMessage(buildMessage({ topic: 't', body: 'x', queueOffset: big }))
    assert.ok(msg)
    assert.equal(msg.offset, big.toString())
  })
})

describe('decodeMessages 批量解码', () => {
  it('解析连续三条消息', () => {
    const buf = Buffer.concat([
      buildMessage({ topic: 't', body: 'm1', queueOffset: 0n }),
      buildMessage({ topic: 't', body: 'm2', queueOffset: 1n }),
      buildMessage({ topic: 't', body: 'm3', queueOffset: 2n }),
    ])
    const messages = decodeMessages(buf)
    assert.equal(messages.length, 3)
    assert.deepEqual(
      messages.map((m) => m.value),
      ['m1', 'm2', 'm3'],
    )
    assert.deepEqual(
      messages.map((m) => m.offset),
      ['0', '1', '2'],
    )
  })

  it('空 buffer 返回空数组', () => {
    assert.deepEqual(decodeMessages(Buffer.alloc(0)), [])
  })

  it('尾部残留不完整数据时只返回完整消息', () => {
    const first = buildMessage({ topic: 't', body: 'm1' })
    const second = buildMessage({ topic: 't', body: 'm2' })
    const buf = Buffer.concat([first, second.subarray(0, 10)])
    const messages = decodeMessages(buf)
    assert.equal(messages.length, 1)
    assert.equal(messages[0].value, 'm1')
  })

  it('魔数不符时停止解析', () => {
    const buf = Buffer.concat([
      buildMessage({ topic: 't', body: 'ok' }),
      buildMessage({ topic: 't', body: 'bad', magicCode: 12345 }),
    ])
    const messages = decodeMessages(buf)
    assert.equal(messages.length, 1)
    assert.equal(messages[0].value, 'ok')
  })

  it('首条魔数就不符时返回空数组', () => {
    const buf = buildMessage({ topic: 't', body: 'x', magicCode: 1 })
    assert.deepEqual(decodeMessages(buf), [])
  })

  it('声明长度超出实际字节时返回空数组', () => {
    const buf = buildMessage({ topic: 't', body: 'x' })
    buf.writeInt32BE(buf.length + 100, 0)
    assert.deepEqual(decodeMessages(buf), [])
  })

  it('不同队列的消息各自保留 queueId', () => {
    const buf = Buffer.concat([
      buildMessage({ topic: 't', body: 'a', queueId: 0 }),
      buildMessage({ topic: 't', body: 'b', queueId: 5 }),
    ])
    const messages = decodeMessages(buf)
    assert.deepEqual(
      messages.map((m) => m.partition),
      [0, 5],
    )
  })
})

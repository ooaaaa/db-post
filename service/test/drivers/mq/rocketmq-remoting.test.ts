/**
 * RocketMQ remoting 协议编解码单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  encodeCommand,
  decodeCommand,
  extractFrames,
  markProtocolType,
  getHeaderLength,
  getSerializeType,
  normalizeExtFields,
  normalizeFastJson,
  parseJsonBody,
  isSuccess,
  SERIALIZE_TYPE_JSON,
} from '../../../src/drivers/mq/rocketmq/remoting.js'

/** 构造一个完整的响应帧负载（不含开头 4 字节总长度） */
function buildPayload(header: Record<string, unknown>, body?: Buffer): Buffer {
  const headerData = Buffer.from(JSON.stringify(header), 'utf-8')
  const bodyData = body ?? Buffer.alloc(0)
  const payload = Buffer.alloc(4 + headerData.length + bodyData.length)
  payload.writeInt32BE(markProtocolType(headerData.length, SERIALIZE_TYPE_JSON), 0)
  headerData.copy(payload, 4)
  bodyData.copy(payload, 4 + headerData.length)
  return payload
}

/** 给负载加上 4 字节总长度前缀，模拟 TCP 流 */
function withLengthPrefix(payload: Buffer): Buffer {
  const frame = Buffer.alloc(4 + payload.length)
  frame.writeInt32BE(payload.length, 0)
  payload.copy(frame, 4)
  return frame
}

describe('markProtocolType 与解包', () => {
  it('打包后可还原 header 长度与序列化类型', () => {
    const marker = markProtocolType(1234, SERIALIZE_TYPE_JSON)
    assert.equal(getHeaderLength(marker), 1234)
    assert.equal(getSerializeType(marker), SERIALIZE_TYPE_JSON)
  })

  it('非 JSON 序列化类型也能还原', () => {
    const marker = markProtocolType(100, 1)
    assert.equal(getHeaderLength(marker), 100)
    assert.equal(getSerializeType(marker), 1)
  })

  it('header 长度取低 24 位', () => {
    const marker = markProtocolType(0xffffff, 0)
    assert.equal(getHeaderLength(marker), 0xffffff)
  })
})

describe('normalizeExtFields', () => {
  it('数字与布尔转为字符串', () => {
    assert.deepEqual(normalizeExtFields({ a: 1, b: true, c: 'x' }), { a: '1', b: 'true', c: 'x' })
  })

  it('undefined 字段被剔除', () => {
    assert.deepEqual(normalizeExtFields({ a: 1, b: undefined }), { a: '1' })
  })

  it('入参为 undefined 时返回空对象', () => {
    assert.deepEqual(normalizeExtFields(undefined), {})
  })

  it('0 与 false 不会被剔除', () => {
    assert.deepEqual(normalizeExtFields({ a: 0, b: false }), { a: '0', b: 'false' })
  })
})

describe('encodeCommand', () => {
  it('帧结构为 总长度 + 标记 + header + body', () => {
    const body = Buffer.from('hello', 'utf-8')
    const frame = encodeCommand({ code: 105, opaque: 7, extFields: { topic: 't' }, body })

    const totalLength = frame.readInt32BE(0)
    assert.equal(totalLength, frame.length - 4, '总长度不含自身 4 字节')

    const marker = frame.readInt32BE(4)
    const headerLength = getHeaderLength(marker)
    assert.equal(getSerializeType(marker), SERIALIZE_TYPE_JSON)
    assert.equal(4 + headerLength + body.length, totalLength)

    const header = JSON.parse(frame.subarray(8, 8 + headerLength).toString('utf-8'))
    assert.equal(header.code, 105)
    assert.equal(header.opaque, 7)
    assert.deepEqual(header.extFields, { topic: 't' })
    assert.equal(frame.subarray(8 + headerLength).toString('utf-8'), 'hello')
  })

  it('无 body 时帧只含 header', () => {
    const frame = encodeCommand({ code: 206, opaque: 1 })
    const marker = frame.readInt32BE(4)
    assert.equal(frame.readInt32BE(0), 4 + getHeaderLength(marker))
  })

  it('编码后可被 decodeCommand 还原', () => {
    const frame = encodeCommand({ code: 10, opaque: 42, extFields: { a: '1' }, body: Buffer.from('x') })
    const decoded = decodeCommand(frame.subarray(4))
    assert.equal(decoded.header.code, 10)
    assert.equal(decoded.header.opaque, 42)
    assert.equal(decoded.body?.toString('utf-8'), 'x')
  })

  it('header 含语言与版本标识', () => {
    const frame = encodeCommand({ code: 1, opaque: 1 })
    const marker = frame.readInt32BE(4)
    const header = JSON.parse(frame.subarray(8, 8 + getHeaderLength(marker)).toString('utf-8'))
    assert.equal(header.language, 'OTHER')
    assert.equal(typeof header.version, 'number')
    assert.equal(header.flag, 0)
  })
})

describe('decodeCommand', () => {
  it('解析成功响应', () => {
    const payload = buildPayload({ code: 0, opaque: 3, remark: null }, Buffer.from('{"a":1}'))
    const decoded = decodeCommand(payload)
    assert.equal(decoded.header.code, 0)
    assert.equal(decoded.header.opaque, 3)
    assert.equal(decoded.body?.toString('utf-8'), '{"a":1}')
  })

  it('无 body 时 body 为 null', () => {
    const decoded = decodeCommand(buildPayload({ code: 0, opaque: 1 }))
    assert.equal(decoded.body, null)
  })

  it('负载过短抛错', () => {
    assert.throws(() => decodeCommand(Buffer.alloc(3)), /响应帧长度不足/)
  })

  it('header 长度超出负载抛错', () => {
    const payload = Buffer.alloc(10)
    payload.writeInt32BE(markProtocolType(999, SERIALIZE_TYPE_JSON), 0)
    assert.throws(() => decodeCommand(payload), /响应头长度非法/)
  })

  it('非 JSON 序列化类型抛错', () => {
    const payload = Buffer.alloc(10)
    payload.writeInt32BE(markProtocolType(2, 1), 0)
    assert.throws(() => decodeCommand(payload), /不支持的序列化类型/)
  })

  it('header 非法 JSON 抛错', () => {
    const bad = Buffer.from('not json', 'utf-8')
    const payload = Buffer.alloc(4 + bad.length)
    payload.writeInt32BE(markProtocolType(bad.length, SERIALIZE_TYPE_JSON), 0)
    bad.copy(payload, 4)
    assert.throws(() => decodeCommand(payload), /响应头不是合法 JSON/)
  })
})

describe('extractFrames', () => {
  it('单个完整帧被取出', () => {
    const payload = buildPayload({ code: 0, opaque: 1 })
    const { frames, rest } = extractFrames(withLengthPrefix(payload))
    assert.equal(frames.length, 1)
    assert.equal(rest.length, 0)
    assert.equal(decodeCommand(frames[0]).header.opaque, 1)
  })

  it('连续两个帧都被取出', () => {
    const stream = Buffer.concat([
      withLengthPrefix(buildPayload({ code: 0, opaque: 1 })),
      withLengthPrefix(buildPayload({ code: 0, opaque: 2 })),
    ])
    const { frames, rest } = extractFrames(stream)
    assert.equal(frames.length, 2)
    assert.equal(rest.length, 0)
    assert.deepEqual(
      frames.map((f) => decodeCommand(f).header.opaque),
      [1, 2],
    )
  })

  it('半个帧留在 rest 中', () => {
    const full = withLengthPrefix(buildPayload({ code: 0, opaque: 1 }))
    const partial = full.subarray(0, full.length - 5)
    const { frames, rest } = extractFrames(partial)
    assert.equal(frames.length, 0)
    assert.equal(rest.length, partial.length)
  })

  it('完整帧加半个帧：取出前者，保留后者', () => {
    const first = withLengthPrefix(buildPayload({ code: 0, opaque: 1 }))
    const second = withLengthPrefix(buildPayload({ code: 0, opaque: 2 }))
    const stream = Buffer.concat([first, second.subarray(0, 6)])
    const { frames, rest } = extractFrames(stream)
    assert.equal(frames.length, 1)
    assert.equal(rest.length, 6)
  })

  it('不足 4 字节时原样保留', () => {
    const { frames, rest } = extractFrames(Buffer.from([1, 2]))
    assert.equal(frames.length, 0)
    assert.equal(rest.length, 2)
  })

  it('帧长度非法抛错', () => {
    const bad = Buffer.alloc(8)
    bad.writeInt32BE(-1, 0)
    assert.throws(() => extractFrames(bad), /响应帧长度非法/)
  })

  it('帧长度超出上限抛错', () => {
    const bad = Buffer.alloc(8)
    bad.writeInt32BE(200 * 1024 * 1024, 0)
    assert.throws(() => extractFrames(bad), /响应帧长度非法/)
  })
})

describe('isSuccess', () => {
  it('code 为 0 是成功', () => {
    assert.equal(isSuccess({ code: 0, opaque: 1, flag: 0 }), true)
  })

  it('非 0 是失败', () => {
    assert.equal(isSuccess({ code: 17, opaque: 1, flag: 0 }), false)
  })
})

describe('normalizeFastJson', () => {
  it('给数字键补引号', () => {
    assert.equal(normalizeFastJson('{0:1}'), '{"0":1}')
  })

  it('多个数字键都被处理', () => {
    assert.equal(normalizeFastJson('{0:1,2:3}'), '{"0":1,"2":3}')
  })

  it('负数键也被处理', () => {
    assert.equal(normalizeFastJson('{-1:5}'), '{"-1":5}')
  })

  it('已带引号的键不受影响', () => {
    assert.equal(normalizeFastJson('{"a":1}'), '{"a":1}')
  })

  it('值中的数字不受影响', () => {
    assert.equal(normalizeFastJson('{"a":123}'), '{"a":123}')
  })
})

describe('parseJsonBody', () => {
  it('解析普通 JSON', () => {
    assert.deepEqual(parseJsonBody<{ a: number }>(Buffer.from('{"a":1}')), { a: 1 })
  })

  it('body 为 null 返回 null', () => {
    assert.equal(parseJsonBody(null), null)
  })

  it('body 为空返回 null', () => {
    assert.equal(parseJsonBody(Buffer.alloc(0)), null)
  })

  it('解析 fastjson 风格的数字键', () => {
    const parsed = parseJsonBody<{ offsetTable: Record<string, number> }>(
      Buffer.from('{"offsetTable":{0:100}}'),
    )
    assert.deepEqual(parsed, { offsetTable: { '0': 100 } })
  })

  it('非法 JSON 抛错', () => {
    assert.throws(() => parseJsonBody(Buffer.from('oops')), /响应体不是合法 JSON/)
  })
})

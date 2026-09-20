/**
 * 构造 RocketMQ CommitLog 格式的消息字节，用于解码测试
 * 字段顺序与 MessageDecoder#encode 一致
 */

import { stringifyProperties, SysFlag } from '../../src/drivers/mq/rocketmq/message-codec.js'

export const MESSAGE_MAGIC_CODE = -626843481

export interface BuildMessageOptions {
  topic: string
  body: string
  queueId?: number
  queueOffset?: bigint
  commitLogOffset?: bigint
  bornTimestamp?: number
  storeTimestamp?: number
  reconsumeTimes?: number
  properties?: Record<string, string>
  /** 使用 IPv6 长度的 bornHost */
  bornHostV6?: boolean
  /** 使用 IPv6 长度的 storeHost */
  storeHostV6?: boolean
  storePort?: number
  magicCode?: number
}

/** 构造单条消息字节 */
export function buildMessage(opts: BuildMessageOptions): Buffer {
  const bodyBytes = Buffer.from(opts.body, 'utf-8')
  const topicBytes = Buffer.from(opts.topic, 'utf-8')
  const propsBytes = Buffer.from(stringifyProperties(opts.properties ?? {}), 'utf-8')

  let sysFlag = 0
  if (opts.bornHostV6) sysFlag |= SysFlag.BORNHOST_V6
  if (opts.storeHostV6) sysFlag |= SysFlag.STOREHOSTADDRESS_V6

  const bornIpLength = opts.bornHostV6 ? 16 : 4
  const storeIpLength = opts.storeHostV6 ? 16 : 4

  const totalSize =
    4 + // TOTALSIZE
    4 + // MAGICCODE
    4 + // BODYCRC
    4 + // QUEUEID
    4 + // FLAG
    8 + // QUEUEOFFSET
    8 + // PHYSICALOFFSET
    4 + // SYSFLAG
    8 + // BORNTIMESTAMP
    bornIpLength +
    4 + // BORNHOST
    8 + // STORETIMESTAMP
    storeIpLength +
    4 + // STOREHOST
    4 + // RECONSUMETIMES
    8 + // PREPARED_TRANSACTION_OFFSET
    4 +
    bodyBytes.length + // BODY
    1 +
    topicBytes.length + // TOPIC
    2 +
    propsBytes.length // PROPERTIES

  const buf = Buffer.alloc(totalSize)
  let pos = 0

  buf.writeInt32BE(totalSize, pos)
  pos += 4
  buf.writeInt32BE(opts.magicCode ?? MESSAGE_MAGIC_CODE, pos)
  pos += 4
  buf.writeInt32BE(0, pos) // BODYCRC
  pos += 4
  buf.writeInt32BE(opts.queueId ?? 0, pos)
  pos += 4
  buf.writeInt32BE(0, pos) // FLAG
  pos += 4
  buf.writeBigInt64BE(opts.queueOffset ?? 0n, pos)
  pos += 8
  buf.writeBigInt64BE(opts.commitLogOffset ?? 0n, pos)
  pos += 8
  buf.writeInt32BE(sysFlag, pos)
  pos += 4
  buf.writeBigInt64BE(BigInt(opts.bornTimestamp ?? 0), pos)
  pos += 8

  // BORNHOST：地址字节全 0 + 端口
  pos += bornIpLength
  buf.writeUInt32BE(10911, pos)
  pos += 4

  buf.writeBigInt64BE(BigInt(opts.storeTimestamp ?? 0), pos)
  pos += 8

  // STOREHOST：写入 127.0.0.1 便于验证 msgId
  if (storeIpLength === 4) {
    buf[pos] = 127
    buf[pos + 1] = 0
    buf[pos + 2] = 0
    buf[pos + 3] = 1
  }
  pos += storeIpLength
  buf.writeUInt32BE(opts.storePort ?? 10911, pos)
  pos += 4

  buf.writeInt32BE(opts.reconsumeTimes ?? 0, pos)
  pos += 4
  buf.writeBigInt64BE(0n, pos) // PREPARED_TRANSACTION_OFFSET
  pos += 8

  buf.writeInt32BE(bodyBytes.length, pos)
  pos += 4
  bodyBytes.copy(buf, pos)
  pos += bodyBytes.length

  buf.writeUInt8(topicBytes.length, pos)
  pos += 1
  topicBytes.copy(buf, pos)
  pos += topicBytes.length

  buf.writeUInt16BE(propsBytes.length, pos)
  pos += 2
  propsBytes.copy(buf, pos)

  return buf
}

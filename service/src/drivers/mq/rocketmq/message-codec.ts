/**
 * RocketMQ 消息二进制编解码
 *
 * 字段顺序取自 apache/rocketmq release-5.3.1 MessageDecoder#encode：
 *   TOTALSIZE(4) MAGICCODE(4) BODYCRC(4) QUEUEID(4) FLAG(4) QUEUEOFFSET(8)
 *   PHYSICALOFFSET(8) SYSFLAG(4) BORNTIMESTAMP(8) BORNHOST(ip+port)
 *   STORETIMESTAMP(8) STOREHOST(ip+port) RECONSUMETIMES(4)
 *   PREPARED_TRANSACTION_OFFSET(8) BODY(4+n) TOPIC(1+n) PROPERTIES(2+n)
 */

import { unzipSync } from 'node:zlib'

/** 属性字符串中的键值分隔符与属性分隔符 */
const NAME_VALUE_SEPARATOR = '\u0001'
const PROPERTY_SEPARATOR = '\u0002'

/** sysFlag 位标志 */
export const SysFlag = {
  COMPRESSED: 0x1,
  BORNHOST_V6: 0x1 << 4,
  STOREHOSTADDRESS_V6: 0x1 << 5,
} as const

/** 消息魔数，用于校验帧起始位置 */
export const MESSAGE_MAGIC_CODE = -626843481
export const MESSAGE_MAGIC_CODE_V2 = -626843477

/** 解码后的消息，字段名对应设计文档定义的统一结构 */
export interface RocketMessage {
  topic: string
  partition: number
  offset: string
  commitLogOffset: string
  key: string | null
  value: string | null
  timestamp: number
  storeTimestamp: number
  reconsumeTimes: number
  headers: Record<string, string>
  tag: string | null
  msgId: string | null
}

/** 把 properties 字符串解析为键值对 */
export function parseProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (text.length === 0) return out
  for (const pair of text.split(PROPERTY_SEPARATOR)) {
    if (pair.length === 0) continue
    const idx = pair.indexOf(NAME_VALUE_SEPARATOR)
    if (idx <= 0) continue
    out[pair.slice(0, idx)] = pair.slice(idx + 1)
  }
  return out
}

/** 把键值对序列化为 properties 字符串 */
export function stringifyProperties(props: Record<string, string>): string {
  let out = ''
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue
    out += `${key}${NAME_VALUE_SEPARATOR}${value}${PROPERTY_SEPARATOR}`
  }
  return out
}

/** 解压消息体，压缩类型未知时返回原始数据 */
function decompressBody(body: Buffer, sysFlag: number): Buffer {
  if ((sysFlag & SysFlag.COMPRESSED) === 0) return body
  try {
    return unzipSync(body)
  } catch {
    // 非 zlib 压缩（lz4/zstd）无内置支持，返回原始字节
    return body
  }
}

/** 由 storeHost 与 commitLogOffset 组装 msgId，与 Java 侧 createMessageId 一致 */
export function buildMsgId(hostBytes: Buffer, port: number, commitLogOffset: bigint): string {
  const buf = Buffer.alloc(hostBytes.length + 4 + 8)
  hostBytes.copy(buf, 0)
  buf.writeUInt32BE(port, hostBytes.length)
  buf.writeBigInt64BE(commitLogOffset, hostBytes.length + 4)
  return buf.toString('hex').toUpperCase()
}

/**
 * 解码一批消息
 * 遇到不完整或魔数不符的数据即停止，返回已成功解析的部分
 */
export function decodeMessages(buffer: Buffer): RocketMessage[] {
  const messages: RocketMessage[] = []
  let offset = 0

  while (offset + 8 <= buffer.length) {
    const totalSize = buffer.readInt32BE(offset)
    if (totalSize < 8 || offset + totalSize > buffer.length) break

    const magic = buffer.readInt32BE(offset + 4)
    if (magic !== MESSAGE_MAGIC_CODE && magic !== MESSAGE_MAGIC_CODE_V2) break

    const message = decodeSingleMessage(buffer.subarray(offset, offset + totalSize))
    if (!message) break
    messages.push(message)
    offset += totalSize
  }

  return messages
}

/** 解码单条消息，字段越界时返回 null 而非抛错 */
export function decodeSingleMessage(buf: Buffer): RocketMessage | null {
  try {
    let pos = 4 // 跳过 TOTALSIZE
    pos += 4 // MAGICCODE
    pos += 4 // BODYCRC

    const queueId = buf.readInt32BE(pos)
    pos += 4

    pos += 4 // FLAG

    const queueOffset = buf.readBigInt64BE(pos)
    pos += 8

    const commitLogOffset = buf.readBigInt64BE(pos)
    pos += 8

    const sysFlag = buf.readInt32BE(pos)
    pos += 4

    const bornTimestamp = Number(buf.readBigInt64BE(pos))
    pos += 8

    // BORNHOST：IPv4 为 4 字节，IPv6 为 16 字节，之后跟 4 字节端口
    const bornIpLength = (sysFlag & SysFlag.BORNHOST_V6) === 0 ? 4 : 16
    pos += bornIpLength + 4

    const storeTimestamp = Number(buf.readBigInt64BE(pos))
    pos += 8

    const storeIpLength = (sysFlag & SysFlag.STOREHOSTADDRESS_V6) === 0 ? 4 : 16
    const storeHostBytes = buf.subarray(pos, pos + storeIpLength)
    pos += storeIpLength
    const storePort = buf.readUInt32BE(pos)
    pos += 4

    const reconsumeTimes = buf.readInt32BE(pos)
    pos += 4

    pos += 8 // PREPARED_TRANSACTION_OFFSET

    const bodyLength = buf.readInt32BE(pos)
    pos += 4
    let body: Buffer | null = null
    if (bodyLength > 0) {
      body = decompressBody(buf.subarray(pos, pos + bodyLength), sysFlag)
      pos += bodyLength
    }

    const topicLength = buf.readUInt8(pos)
    pos += 1
    const topic = buf.subarray(pos, pos + topicLength).toString('utf-8')
    pos += topicLength

    const propertiesLength = buf.readUInt16BE(pos)
    pos += 2
    const properties =
      propertiesLength > 0 ? parseProperties(buf.subarray(pos, pos + propertiesLength).toString('utf-8')) : {}

    return {
      topic,
      partition: queueId,
      offset: queueOffset.toString(),
      commitLogOffset: commitLogOffset.toString(),
      key: properties['KEYS'] ?? null,
      value: body ? body.toString('utf-8') : null,
      timestamp: bornTimestamp,
      storeTimestamp,
      reconsumeTimes,
      headers: properties,
      tag: properties['TAGS'] ?? null,
      msgId: properties['UNIQ_KEY'] ?? buildMsgId(storeHostBytes, storePort, commitLogOffset),
    }
  } catch {
    return null
  }
}

/**
 * 从 msgId 反解 commitLogOffset
 * msgId 结构为 [ip 4 或 16 字节][port 4 字节][offset 8 字节] 的十六进制串
 */
export function parseCommitLogOffsetFromMsgId(msgId: string): bigint | null {
  if (!/^[0-9A-Fa-f]+$/.test(msgId)) return null
  const buf = Buffer.from(msgId, 'hex')
  // IPv4: 4 + 4 + 8 = 16 字节；IPv6: 16 + 4 + 8 = 28 字节
  if (buf.length !== 16 && buf.length !== 28) return null
  return buf.readBigInt64BE(buf.length - 8)
}

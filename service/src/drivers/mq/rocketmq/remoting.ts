/**
 * RocketMQ remoting 协议编解码
 *
 * 二进制格式（大端）：
 *   [4 字节总长度][4 字节 headerLength|serializeType][headerData][body]
 * 高 8 位为 serializeType（JSON = 0），低 24 位为 header 长度。
 * 参考 apache/rocketmq release-5.3.1 RemotingCommand#encode
 */

import { LANGUAGE_CODE_OTHER, CLIENT_VERSION, ResponseCode } from './request-code.js'

/** JSON 序列化类型标识 */
export const SERIALIZE_TYPE_JSON = 0

/** 协议帧头部，对应 Java 侧 RemotingCommand 的可序列化字段 */
export interface RemotingHeader {
  code: number
  language?: string
  version?: number
  opaque: number
  flag: number
  remark?: string | null
  extFields?: Record<string, string> | null
  serializeTypeCurrentRPC?: string
}

/** 完整协议帧 */
export interface RemotingCommand {
  header: RemotingHeader
  body: Buffer | null
}

/** 请求帧构造参数 */
export interface RemotingRequest {
  code: number
  opaque: number
  /** 自定义头字段，值统一转为字符串 */
  extFields?: Record<string, string | number | boolean | undefined>
  body?: Buffer | null
}

/** 把 extFields 的值统一转为字符串，并剔除 undefined */
export function normalizeExtFields(
  fields: Record<string, string | number | boolean | undefined> | undefined,
): Record<string, string> {
  if (!fields) return {}
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue
    out[key] = typeof value === 'string' ? value : String(value)
  }
  return out
}

/** 编码请求帧 */
export function encodeCommand(request: RemotingRequest): Buffer {
  const header: RemotingHeader = {
    code: request.code,
    language: LANGUAGE_CODE_OTHER,
    version: CLIENT_VERSION,
    opaque: request.opaque,
    flag: 0,
    extFields: normalizeExtFields(request.extFields),
  }

  const headerData = Buffer.from(JSON.stringify(header), 'utf-8')
  const body = request.body ?? Buffer.alloc(0)
  // 总长度不含开头的 4 字节长度字段本身
  const totalLength = 4 + headerData.length + body.length

  const frame = Buffer.allocUnsafe(4 + totalLength)
  frame.writeInt32BE(totalLength, 0)
  frame.writeInt32BE(markProtocolType(headerData.length, SERIALIZE_TYPE_JSON), 4)
  headerData.copy(frame, 8)
  if (body.length > 0) body.copy(frame, 8 + headerData.length)
  return frame
}

/** 把 header 长度与序列化类型打包进一个 int32 */
export function markProtocolType(headerLength: number, serializeType: number): number {
  return ((serializeType << 24) | (headerLength & 0x00ffffff)) | 0
}

/** 从打包值中取出 header 长度 */
export function getHeaderLength(value: number): number {
  return value & 0x00ffffff
}

/** 从打包值中取出序列化类型 */
export function getSerializeType(value: number): number {
  return (value >> 24) & 0xff
}

/**
 * 解码响应帧
 * 输入为不含开头 4 字节总长度的负载
 */
export function decodeCommand(payload: Buffer): RemotingCommand {
  if (payload.length < 4) {
    throw new Error(`响应帧长度不足: ${payload.length}`)
  }

  const marker = payload.readInt32BE(0)
  const headerLength = getHeaderLength(marker)
  const serializeType = getSerializeType(marker)

  if (serializeType !== SERIALIZE_TYPE_JSON) {
    throw new Error(`不支持的序列化类型: ${serializeType}`)
  }
  if (headerLength > payload.length - 4) {
    throw new Error(`响应头长度非法: ${headerLength}`)
  }

  const headerJson = payload.subarray(4, 4 + headerLength).toString('utf-8')
  let header: RemotingHeader
  try {
    header = JSON.parse(headerJson) as RemotingHeader
  } catch {
    throw new Error('响应头不是合法 JSON')
  }

  const body = payload.length > 4 + headerLength ? payload.subarray(4 + headerLength) : null
  return { header, body }
}

/** 从 TCP 流中切分完整帧，返回已完整的帧负载与剩余数据 */
export function extractFrames(buffer: Buffer): { frames: Buffer[]; rest: Buffer } {
  const frames: Buffer[] = []
  let offset = 0

  while (buffer.length - offset >= 4) {
    const totalLength = buffer.readInt32BE(offset)
    if (totalLength < 4 || totalLength > 64 * 1024 * 1024) {
      throw new Error(`响应帧长度非法: ${totalLength}`)
    }
    if (buffer.length - offset - 4 < totalLength) break
    frames.push(buffer.subarray(offset + 4, offset + 4 + totalLength))
    offset += 4 + totalLength
  }

  return { frames, rest: buffer.subarray(offset) }
}

/** 响应是否成功 */
export function isSuccess(header: RemotingHeader): boolean {
  return header.code === ResponseCode.SUCCESS
}

/** 解析响应 body 为 JSON 对象，body 为空时返回 null */
export function parseJsonBody<T>(body: Buffer | null): T | null {
  if (!body || body.length === 0) return null
  const text = body.toString('utf-8')
  try {
    return JSON.parse(normalizeFastJson(text)) as T
  } catch {
    throw new Error('响应体不是合法 JSON')
  }
}

/**
 * RocketMQ 服务端用 fastjson 序列化，Map 的键可能是未加引号的数字或对象字面量。
 * 这里把形如 {0:1} 的键补上引号，避免 JSON.parse 失败。
 */
export function normalizeFastJson(text: string): string {
  return text.replace(/([{,])\s*(-?\d+)\s*:/g, '$1"$2":')
}

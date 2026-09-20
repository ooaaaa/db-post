/**
 * RocketMQ TCP 传输层
 * 每次请求建立短连接，与项目"无状态、不维护长连接"的定位一致
 */

import { connect, type Socket } from 'node:net'
import {
  encodeCommand,
  decodeCommand,
  extractFrames,
  isSuccess,
  type RemotingCommand,
  type RemotingRequest,
} from './remoting.js'

let opaqueSeed = 0

/** 单进程内递增的请求序号 */
export function nextOpaque(): number {
  opaqueSeed = (opaqueSeed + 1) & 0x7fffffff
  return opaqueSeed
}

/** 请求发送函数签名，便于测试时替换 */
export type Invoker = (
  address: string,
  request: Omit<RemotingRequest, 'opaque'>,
  timeout: number,
) => Promise<RemotingCommand>

/** 解析 host:port */
export function parseAddress(address: string): { host: string; port: number } {
  const idx = address.lastIndexOf(':')
  if (idx <= 0) throw new Error(`地址格式非法: ${address}`)
  const host = address.slice(0, idx)
  const port = Number(address.slice(idx + 1))
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`地址端口非法: ${address}`)
  }
  return { host, port }
}

/** 向指定地址发送一次请求并等待响应 */
export const invoke: Invoker = (address, request, timeout) => {
  const { host, port } = parseAddress(address)
  const opaque = nextOpaque()
  const frame = encodeCommand({ ...request, opaque })

  return new Promise<RemotingCommand>((resolve, reject) => {
    let socket: Socket
    let buffer: Buffer = Buffer.alloc(0)
    let settled = false

    const finish = (err: Error | null, value?: RemotingCommand) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      if (err) reject(err)
      else resolve(value as RemotingCommand)
    }

    const timer = setTimeout(() => {
      finish(new Error(`RocketMQ 请求超时（${timeout}ms）: ${address}`))
    }, timeout)

    socket = connect({ host, port }, () => {
      socket.write(frame)
    })

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk])
      let frames: Buffer[]
      try {
        const extracted = extractFrames(buffer)
        frames = extracted.frames
        buffer = extracted.rest
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)))
        return
      }

      for (const payload of frames) {
        try {
          const command = decodeCommand(payload)
          // 只认自己发出的那个请求序号，忽略无关帧
          if (command.header.opaque !== opaque) continue
          finish(null, command)
          return
        } catch (err) {
          finish(err instanceof Error ? err : new Error(String(err)))
          return
        }
      }
    })

    socket.on('error', (err) => {
      finish(new Error(`RocketMQ 连接失败 ${address}: ${err.message}`))
    })

    socket.on('close', () => {
      finish(new Error(`RocketMQ 连接被关闭: ${address}`))
    })
  })
}

/** 发送请求并要求响应码为成功，否则抛出带 remark 的错误 */
export async function invokeOk(
  invoker: Invoker,
  address: string,
  request: Omit<RemotingRequest, 'opaque'>,
  timeout: number,
): Promise<RemotingCommand> {
  const command = await invoker(address, request, timeout)
  if (!isSuccess(command.header)) {
    const remark = command.header.remark || `响应码 ${command.header.code}`
    throw new Error(`RocketMQ 返回错误: ${remark}`)
  }
  return command
}

/**
 * Cloudflare Tunnel 临时穿透
 * 使用 cloudflared 的 quick tunnel 功能获取临时公网域名
 */

import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'

let tunnelProcess: ChildProcess | null = null
let tunnelUrl: string | null = null

/** 启动 cloudflared 临时隧道 */
export function startTunnel(port: number): Promise<string | null> {
  return new Promise((resolve) => {
    // 检测 cloudflared 是否可用
    const which = spawn('which', ['cloudflared'])
    which.on('close', (code) => {
      if (code !== 0) {
        console.log('[Tunnel] cloudflared 未安装，跳过临时穿透')
        resolve(null)
        return
      }

      const proc = spawn('cloudflared', ['tunnel', '--url', `http://localhost:${port}`], {
        stdio: ['ignore', 'pipe', 'pipe'],
      })

      tunnelProcess = proc
      let resolved = false

      // cloudflared 在 stderr 输出隧道 URL
      const handleOutput = (data: Buffer) => {
        const line = data.toString()
        const match = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)
        if (match && !resolved) {
          resolved = true
          tunnelUrl = match[0]
          resolve(tunnelUrl)
        }
      }

      proc.stdout?.on('data', handleOutput)
      proc.stderr?.on('data', handleOutput)

      proc.on('error', () => {
        if (!resolved) {
          resolved = true
          console.log('[Tunnel] cloudflared 启动失败，跳过临时穿透')
          resolve(null)
        }
      })

      proc.on('close', () => {
        tunnelProcess = null
        tunnelUrl = null
      })

      // 10 秒超时
      setTimeout(() => {
        if (!resolved) {
          resolved = true
          console.log('[Tunnel] cloudflared 获取域名超时，跳过临时穿透')
          resolve(null)
        }
      }, 10000)
    })
  })
}

/** 停止隧道 */
export function stopTunnel() {
  if (tunnelProcess) {
    tunnelProcess.kill('SIGTERM')
    tunnelProcess = null
    tunnelUrl = null
  }
}

/** 获取当前隧道 URL */
export function getTunnelUrl(): string | null {
  return tunnelUrl
}

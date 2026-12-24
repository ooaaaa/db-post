/**
 * 启动信息展示
 * 打印所有可访问地址，方便用户复制
 */

import { getLocalIPs } from './network.js'
import { SERVICE_VERSION } from './version.js'

interface BannerOptions {
  port: number
  token: string
  dbTypes: string[]
  mqTypes: string[]
  tunnelUrl: string | null
}

/** 只显示 Token 首尾，避免启动日志泄露完整凭据 */
function maskToken(token: string): string {
  if (token.length <= 8) return '****'
  return `${token.slice(0, 2)}****${token.slice(-2)}`
}

export function printBanner(opts: BannerOptions) {
  const { port, token, dbTypes, mqTypes, tunnelUrl } = opts
  const ips = getLocalIPs()

  const lines: string[] = []
  const w = 60 // 框宽度

  lines.push('')
  lines.push(`  db-post v${SERVICE_VERSION}`)
  lines.push('')

  // Token 只显示首尾，避免启动日志泄露完整凭据
  lines.push(`  Token: ${maskToken(token)}  (来自 DBX_TOKEN)`)

  lines.push('')

  // 本机访问
  lines.push(`  本机访问:`)
  lines.push(`    http://localhost:${port}/api`)

  // 内网访问
  if (ips.length > 0) {
    lines.push('')
    lines.push(`  内网访问:`)
    for (const ip of ips) {
      const padded = `http://${ip.address}:${port}/api`
      lines.push(`    ${padded}  (${ip.iface})`)
    }
  }

  // 临时公网穿透
  if (tunnelUrl) {
    lines.push('')
    lines.push(`  临时公网穿透:`)
    lines.push(`    ${tunnelUrl}/api`)
  }

  lines.push('')

  // 已加载的数据库类型
  lines.push(`  关系型数据库: ${dbTypes.join(', ')}`)
  lines.push(`  消息队列: ${mqTypes.join(', ')}`)
  lines.push(`  其他: redis, mongodb, neo4j, elasticsearch, hbase, milvus`)

  lines.push('')

  // 画框
  const maxLen = Math.max(w, ...lines.map((l) => l.length + 2))
  const top = '╭' + '─'.repeat(maxLen) + '╮'
  const bot = '╰' + '─'.repeat(maxLen) + '╯'

  console.log(top)
  for (const line of lines) {
    const padRight = maxLen - line.length
    console.log('│' + line + ' '.repeat(padRight) + '│')
  }
  console.log(bot)
}

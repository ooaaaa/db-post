/**
 * 网络信息工具
 * 获取本机所有网卡 IP 地址
 */

import os from 'node:os'

export interface NetworkAddress {
  /** 网卡名称 */
  iface: string
  /** IPv4 地址 */
  address: string
}

/** 获取所有非回环 IPv4 地址 */
export function getLocalIPs(): NetworkAddress[] {
  const interfaces = os.networkInterfaces()
  const results: NetworkAddress[] = []

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue
    for (const addr of addrs) {
      // 只取 IPv4、非回环
      if (addr.family === 'IPv4' && !addr.internal) {
        results.push({ iface: name, address: addr.address })
      }
    }
  }

  return results
}

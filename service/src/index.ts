#!/usr/bin/env node
/**
 * DBX Service 入口
 * 统一数据库/中间件 HTTP API 网关
 */

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { serve } from '@hono/node-server'
import { createAuthMiddleware } from './middleware/auth.js'
import { MIN_TOKEN_LENGTH, resolveAuthToken, TOKEN_GENERATE_HINT } from './lib/auth-token.js'
import { AuthFailureLimiter } from './lib/auth-rate-limit.js'
import { authRoutes } from './routes/auth.js'
import { sqlRoutes } from './routes/sql.js'
import { redisRoutes } from './routes/redis.js'
import { mongodbRoutes } from './routes/mongodb.js'
import { neo4jRoutes } from './routes/neo4j.js'
import { elasticsearchRoutes } from './routes/elasticsearch.js'
import { hbaseRoutes } from './routes/hbase.js'
import { milvusRoutes } from './routes/milvus.js'
import { mqRoutes } from './routes/mq.js'
import { getLoadedDbTypes } from './drivers/sql/index.js'
import { SUPPORTED_MQ_TYPES } from './drivers/mq/index.js'
import { printBanner } from './lib/banner.js'
import { SERVICE_VERSION } from './lib/version.js'
import { startTunnel, stopTunnel } from './lib/cloudflared.js'

// --- 启动配置 ---
const port = Number(process.env.PORT) || 3901
const authConfig = resolveAuthToken()

// 未配置 Token 直接拒绝启动，避免出现无鉴权或弱口令实例
if (authConfig.token === null) {
  console.error('[AUTH] 未设置 DBX_TOKEN，服务拒绝启动')
  console.error(`[AUTH] 请设置至少 ${MIN_TOKEN_LENGTH} 位随机字符串`)
  console.error(`[AUTH] 示例：${TOKEN_GENERATE_HINT}`)
  process.exit(1)
}
const authToken = authConfig.token

const tunnelRequested = process.env.DBX_TUNNEL !== '0' && process.env.DBX_TUNNEL !== 'false'
// 显式 DBX_TRUST_PROXY=1 才始终信任转发头；隧道模式下只信任回环对端（cloudflared），
// 避免 LAN 直连客户端伪造转发头绕过审计和限流
const trustProxy = process.env.DBX_TRUST_PROXY === '1'
const trustProxyLoopback = tunnelRequested
// 认证失败限流：同一来源 1 小时内最多 5 次失败
const authLimiter = new AuthFailureLimiter()
const authLimiterCleanup = setInterval(() => authLimiter.cleanup(), 10 * 60 * 1000)
authLimiterCleanup.unref()

const app = new Hono()

// --- 中间件 ---
// CORS 暂定全开：不携带 Cookie，鉴权完全依赖 Bearer Token
app.use('*', cors({ origin: '*' }))
app.use('/api/*', createAuthMiddleware(authToken, {
  trustProxy,
  trustProxyLoopback,
  rateLimiter: authLimiter,
}))

// --- 路由 ---
app.route('/api', sqlRoutes)                      // POST /api/sql/{dbType} + POST /api/ping
app.route('/api/auth', authRoutes)                // GET /api/auth/verify
app.route('/api/redis', redisRoutes)              // POST /api/redis/command
app.route('/api/mongodb', mongodbRoutes)          // POST /api/mongodb/command
app.route('/api/neo4j', neo4jRoutes)              // POST /api/neo4j/cypher
app.route('/api/elasticsearch', elasticsearchRoutes) // POST /api/elasticsearch/request
app.route('/api/hbase', hbaseRoutes)              // POST /api/hbase/action
app.route('/api/milvus', milvusRoutes)            // POST /api/milvus/action
app.route('/api/mq', mqRoutes)                    // POST /api/mq/{mqType}/admin + message

// --- 健康检查 ---
app.get('/api/health', (c) => c.json({
  ok: true,
  version: SERVICE_VERSION,
  name: 'db-post',
  supportedTypes: {
    sql: getLoadedDbTypes(),
    redis: ['redis'],
    mongodb: ['mongodb'],
    neo4j: ['neo4j'],
    elasticsearch: ['elasticsearch'],
    hbase: ['hbase'],
    milvus: ['milvus'],
    mq: SUPPORTED_MQ_TYPES,
  },
}))

// --- 启动 ---

// 鉴权配置检查：弱 Token 只告警，不阻断启动
console.log('[AUTH] Token 校验已启用，来源: DBX_TOKEN')
for (const warning of authConfig.warnings) {
  console.warn(`[AUTH] ${warning}`)
}

serve({ fetch: app.fetch, port }, async () => {
  // 尝试启动 cloudflared 隧道
  let tunnelUrl: string | null = null
  if (tunnelRequested) {
    tunnelUrl = await startTunnel(port)
  }

  // 打印启动信息
  printBanner({
    port,
    token: authToken,
    dbTypes: getLoadedDbTypes(),
    mqTypes: [...SUPPORTED_MQ_TYPES],
    tunnelUrl,
  })
})

// 优雅退出
function shutdown() {
  console.log('\ndb-post 正在停止...')
  clearInterval(authLimiterCleanup)
  stopTunnel()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

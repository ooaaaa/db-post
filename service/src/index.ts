#!/usr/bin/env node
/**
 * DBX Service 入口
 * 统一数据库/中间件 HTTP API 网关
 */

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { serve } from '@hono/node-server'
import { authMiddleware } from './middleware/auth.js'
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

const app = new Hono()

// --- 中间件 ---
app.use('*', cors())
app.use('/api/*', authMiddleware)

// --- 路由 ---
app.route('/api', sqlRoutes)                      // POST /api/sql/{dbType} + POST /api/ping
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

const port = Number(process.env.PORT) || 3901
const token = process.env.DBX_TOKEN || 'dbx'
const enableTunnel = process.env.DBX_TUNNEL !== '0' && process.env.DBX_TUNNEL !== 'false'

serve({ fetch: app.fetch, port }, async () => {
  // 尝试启动 cloudflared 隧道
  let tunnelUrl: string | null = null
  if (enableTunnel) {
    tunnelUrl = await startTunnel(port)
  }

  // 打印启动信息
  printBanner({
    port,
    token,
    dbTypes: getLoadedDbTypes(),
    mqTypes: [...SUPPORTED_MQ_TYPES],
    tunnelUrl,
  })
})

// 优雅退出
function shutdown() {
  console.log('\ndb-post 正在停止...')
  stopTunnel()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

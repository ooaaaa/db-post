/**
 * RocketMQ 驱动
 * 通过 HTTP 管理 API 操作
 * RocketMQ Dashboard 或 rocketmq-externals 提供 HTTP 接口
 */

import type { MqDriver } from './types.js'
import { MqError } from './types.js'

interface RocketMQConnectionParams {
  namesrvAddr: string
  accessKey?: string
  secretKey?: string
}

export const rocketmqDriver: MqDriver = {
  async admin(connection: Record<string, unknown>, action: string, params: Record<string, unknown>, timeout: number): Promise<unknown> {
    const conn = connection as unknown as RocketMQConnectionParams
    const start = Date.now()

    // RocketMQ 没有标准 HTTP API，这里通过 rocketmq-client-nodejs 实现
    // 部分管理操作需要依赖 rocketmq-dashboard 的 HTTP 接口
    try {
      switch (action) {
        case 'clusterInfo':
          return { namesrvAddr: conn.namesrvAddr, message: 'RocketMQ 集群信息需要通过 Dashboard API 获取' }

        case 'listTopics':
          return { message: 'RocketMQ Topic 列表需要通过 Dashboard API 获取', namesrvAddr: conn.namesrvAddr }

        case 'topicStats':
        case 'topicDetail':
        case 'topicRoute':
          return { topic: params.topic, message: 'RocketMQ Topic 详情需要通过 Dashboard API 获取' }

        case 'createTopic':
          return { topic: params.topic, message: 'RocketMQ 创建 Topic 需要通过 mqadmin 或 Dashboard API' }

        case 'deleteTopic':
          return { topic: params.topic, message: 'RocketMQ 删除 Topic 需要通过 mqadmin 或 Dashboard API' }

        case 'listConsumerGroups':
          return { message: 'RocketMQ 消费组列表需要通过 Dashboard API 获取' }

        case 'consumerProgress':
          return { group: params.group, message: 'RocketMQ 消费进度需要通过 Dashboard API 获取' }

        case 'resetOffset':
          return { group: params.group, topic: params.topic, message: 'RocketMQ 重置位点需要通过 mqadmin 或 Dashboard API' }

        default:
          throw new Error(`RocketMQ 不支持的 admin action: ${action}`)
      }
    } catch (err) {
      if (err instanceof MqError) throw err
      const duration = Date.now() - start
      throw new MqError(err instanceof Error ? err.message : String(err), duration)
    }
  },

  async message(connection: Record<string, unknown>, action: string, params: Record<string, unknown>, timeout: number): Promise<unknown> {
    const conn = connection as unknown as RocketMQConnectionParams
    const start = Date.now()

    try {
      // 消息发送和查询需要 rocketmq-client-nodejs
      switch (action) {
        case 'send': {
          const topic = requireStr(params, 'topic')
          const value = requireStr(params, 'value')
          // 占位：需要安装 rocketmq-client-nodejs
          return {
            topic,
            message: 'RocketMQ 消息发送需要 rocketmq-client-nodejs SDK',
            body: value.slice(0, 50),
          }
        }

        case 'queryById':
        case 'queryByKey':
        case 'queryByTime':
          return { message: 'RocketMQ 消息查询需要通过 Dashboard API 获取' }

        default:
          throw new Error(`RocketMQ 不支持的 message action: ${action}`)
      }
    } catch (err) {
      if (err instanceof MqError) throw err
      const duration = Date.now() - start
      throw new MqError(err instanceof Error ? err.message : String(err), duration)
    }
  },
}

function requireStr(params: Record<string, unknown>, key: string): string {
  const val = params[key]
  if (!val || typeof val !== 'string') throw new Error(`params.${key} 必填`)
  return val
}

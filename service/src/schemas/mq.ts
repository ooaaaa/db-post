/**
 * 消息队列请求 schema
 * POST /api/mq/{mqType}/admin
 * POST /api/mq/{mqType}/message
 */

import { z } from 'zod'
import { httpUrlSchema, nonEmptyString, mqTimeoutSchema } from './common.js'

/** 逗号或分号分隔的 host:port 列表 */
function addressListSchema(separator: ',' | ';') {
  return z
    .string()
    .min(1, '必填字段')
    .refine(
      (v) =>
        v
          .split(separator)
          .map((s) => s.trim())
          .every((s) => /^[^\s:]+:\d+$/.test(s)),
      { message: `格式必须是 host:port，多个用 ${separator} 分隔` },
    )
}

/** Kafka 连接参数 */
export const kafkaConnectionSchema = z.object({
  brokers: addressListSchema(','),
  sasl: z
    .object({
      mechanism: z.enum(['plain', 'scram-sha-256', 'scram-sha-512']),
      username: nonEmptyString,
      password: z.string().min(1, '必填字段'),
    })
    .optional(),
  ssl: z.boolean().optional(),
})

/** RabbitMQ 连接参数（Management HTTP API） */
export const rabbitmqConnectionSchema = z.object({
  url: httpUrlSchema,
  username: nonEmptyString,
  password: z.string().min(1, '必填字段'),
  vhost: z.string().min(1).optional(),
})

/** RocketMQ 连接参数 */
export const rocketmqConnectionSchema = z
  .object({
    namesrvAddr: addressListSchema(';'),
    accessKey: z.string().min(1).nullish(),
    secretKey: z.string().min(1).nullish(),
  })
  .refine((v) => Boolean(v.accessKey) === Boolean(v.secretKey), {
    message: 'accessKey 与 secretKey 必须同时提供',
    path: ['accessKey'],
  })

export const mqTypeSchema = z.enum(['kafka', 'rabbitmq', 'rocketmq'])
export type MqTypeName = z.infer<typeof mqTypeSchema>

const connectionSchemas = {
  kafka: kafkaConnectionSchema,
  rabbitmq: rabbitmqConnectionSchema,
  rocketmq: rocketmqConnectionSchema,
} as const

/** 通用 admin action，三种 MQ 均支持 */
const commonAdminActions = [
  'clusterInfo',
  'listTopics',
  'topicDetail',
  'createTopic',
  'deleteTopic',
  'listConsumerGroups',
  'consumerProgress',
  'resetOffset',
] as const

/** 各 MQ 的 admin action 白名单 */
const adminActions = {
  kafka: [...commonAdminActions, 'topicPartitions'] as const,
  rabbitmq: [
    ...commonAdminActions,
    'listExchanges',
    'listBindings',
    'createExchange',
    'deleteExchange',
    'createBinding',
  ] as const,
  rocketmq: [...commonAdminActions, 'topicRoute', 'topicStats'] as const,
}

/** 各 MQ 的 message action 白名单 */
const messageActions = {
  kafka: ['send', 'queryByOffset', 'queryByTime', 'peek'] as const,
  rabbitmq: ['send', 'peek'] as const,
  rocketmq: ['send', 'queryByOffset', 'queryByTime', 'queryById', 'queryByKey', 'peek'] as const,
}

/**
 * admin 请求体
 * params 结构随 action 变化较大，这里统一为宽松记录，
 * 具体必填项由各 action 的 params schema 二次校验
 */
export function mqAdminRequestSchema(mqType: MqTypeName) {
  return z.object({
    connection: connectionSchemas[mqType],
    action: z.enum(adminActions[mqType], { message: `不支持的 admin action` }),
    params: z.record(z.string(), z.unknown()).optional(),
    timeout: mqTimeoutSchema.optional(),
  })
}

export function mqMessageRequestSchema(mqType: MqTypeName) {
  return z.object({
    connection: connectionSchemas[mqType],
    action: z.enum(messageActions[mqType], { message: `不支持的 message action` }),
    params: z.record(z.string(), z.unknown()),
    timeout: mqTimeoutSchema.optional(),
  })
}

/** admin action 的 params 细化校验，按 action 分派 */
const adminParamsSchemas: Record<string, z.ZodType> = {
  clusterInfo: z.object({}).loose(),
  listTopics: z.object({}).loose(),
  topicDetail: z.object({ topic: nonEmptyString }).loose(),
  topicPartitions: z.object({ topic: nonEmptyString }).loose(),
  topicRoute: z.object({ topic: nonEmptyString }).loose(),
  topicStats: z.object({ topic: nonEmptyString }).loose(),
  createTopic: z
    .object({
      topic: nonEmptyString,
      numPartitions: z.number().int('必须是整数').min(1, '不得小于 1').optional(),
      replicationFactor: z.number().int('必须是整数').min(1, '不得小于 1').optional(),
      durable: z.boolean().optional(),
      autoDelete: z.boolean().optional(),
    })
    .loose(),
  deleteTopic: z.object({ topic: nonEmptyString }).loose(),
  listConsumerGroups: z.object({}).loose(),
  consumerProgress: z.object({ group: nonEmptyString, topic: z.string().min(1).optional() }).loose(),
  resetOffset: z
    .object({
      group: nonEmptyString,
      topic: nonEmptyString,
      timestamp: z.number().int('必须是整数').min(0, '不得小于 0').optional(),
      position: z.enum(['earliest', 'latest', 'timestamp']).optional(),
    })
    .loose(),
  listExchanges: z.object({}).loose(),
  listBindings: z.object({ exchange: nonEmptyString }).loose(),
  createExchange: z
    .object({
      exchange: nonEmptyString,
      type: z.enum(['direct', 'fanout', 'topic', 'headers']).optional(),
      durable: z.boolean().optional(),
    })
    .loose(),
  deleteExchange: z.object({ exchange: nonEmptyString }).loose(),
  createBinding: z
    .object({ exchange: nonEmptyString, queue: nonEmptyString, routingKey: z.string().optional() })
    .loose(),
}

/** message action 的 params 细化校验 */
const messageParamsSchemas: Record<string, z.ZodType> = {
  send: z
    .object({
      topic: nonEmptyString,
      value: z.string().min(1, '必填字段'),
      key: z.string().optional(),
      partition: z.number().int('必须是整数').min(0, '不得小于 0').optional(),
      headers: z.record(z.string(), z.string()).optional(),
      tag: z.string().min(1).optional(),
      exchange: z.string().optional(),
      routingKey: z.string().optional(),
    })
    .loose(),
  queryByOffset: z
    .object({
      topic: nonEmptyString,
      partition: z.number().int('必须是整数').min(0, '不得小于 0').optional(),
      offset: z.number().int('必须是整数').min(0, '不得小于 0'),
      count: z.number().int('必须是整数').min(1, '不得小于 1').max(100, '不得大于 100').optional(),
    })
    .loose(),
  queryByTime: z
    .object({
      topic: nonEmptyString,
      begin: z.number().int('必须是整数').min(0, '不得小于 0'),
      end: z.number().int('必须是整数').min(0, '不得小于 0').optional(),
      partition: z.number().int('必须是整数').min(0, '不得小于 0').optional(),
      maxCount: z.number().int('必须是整数').min(1, '不得小于 1').max(100, '不得大于 100').optional(),
    })
    .loose(),
  queryById: z.object({ msgId: nonEmptyString, topic: z.string().min(1).optional() }).loose(),
  queryByKey: z
    .object({
      topic: nonEmptyString,
      key: nonEmptyString,
      maxCount: z.number().int('必须是整数').min(1, '不得小于 1').max(100, '不得大于 100').optional(),
    })
    .loose(),
  peek: z
    .object({
      topic: nonEmptyString,
      count: z.number().int('必须是整数').min(1, '不得小于 1').max(100, '不得大于 100').optional(),
      partition: z.number().int('必须是整数').min(0, '不得小于 0').optional(),
      queue: z.string().min(1).optional(),
    })
    .loose(),
}

/** 取 admin action 对应的 params schema，未定义时返回宽松对象 */
export function adminParamsSchema(action: string): z.ZodType {
  return adminParamsSchemas[action] ?? z.object({}).loose()
}

/** 取 message action 对应的 params schema */
export function messageParamsSchema(action: string): z.ZodType {
  return messageParamsSchemas[action] ?? z.object({}).loose()
}

export type MqAdminRequest = z.infer<ReturnType<typeof mqAdminRequestSchema>>
export type MqMessageRequest = z.infer<ReturnType<typeof mqMessageRequestSchema>>

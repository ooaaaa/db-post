/**
 * MQ 驱动注册表
 */

import type { MqType, MqDriver } from './types.js'
export type { MqType, MqDriver } from './types.js'
export { MqError } from './types.js'

import { kafkaDriver } from './kafka.js'
import { rabbitmqDriver } from './rabbitmq.js'
import { rocketmqDriver } from './rocketmq/index.js'

const drivers: Record<string, MqDriver> = {
  kafka: kafkaDriver,
  rabbitmq: rabbitmqDriver,
  rocketmq: rocketmqDriver,
}

/** 获取 MQ 驱动，不存在则返回 null */
export function getMqDriver(mqType: string): MqDriver | null {
  return drivers[mqType] ?? null
}

/** 所有支持的 mqType */
export const SUPPORTED_MQ_TYPES: MqType[] = ['kafka', 'rabbitmq', 'rocketmq']

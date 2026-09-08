/**
 * MQ 驱动注册表
 */

import type { MqType, MqDriver } from './types'
export type { MqType, MqDriver } from './types'
export { MqError } from './types'

import { kafkaDriver } from './kafka'
import { rabbitmqDriver } from './rabbitmq'
import { rocketmqDriver } from './rocketmq'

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

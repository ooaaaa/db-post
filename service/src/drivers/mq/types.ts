/**
 * 消息队列驱动通用类型
 */

/** 支持的 MQ 类型 */
export type MqType = 'kafka' | 'rabbitmq' | 'rocketmq'

/** MQ 驱动接口 */
export interface MqDriver {
  /** 执行管理操作 */
  admin(connection: Record<string, unknown>, action: string, params: Record<string, unknown>, timeout: number): Promise<unknown>
  /** 执行消息操作 */
  message(connection: Record<string, unknown>, action: string, params: Record<string, unknown>, timeout: number): Promise<unknown>
}

/** MQ 操作错误 */
export class MqError extends Error {
  duration: number
  constructor(message: string, duration: number) {
    super(message)
    this.name = 'MqError'
    this.duration = duration
  }
}

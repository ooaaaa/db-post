/**
 * 数据库驱动通用类型
 */

/** 支持的数据库类型 */
export type DbType = 'postgres' | 'mysql' | 'sqlite' | 'mssql' | 'oracle'

/** 统一查询结果 */
export interface QueryResult {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  /** 数据库返回的命令类型，如 SELECT、UPDATE、CREATE */
  command?: string
  totalFetched: number
  truncated: boolean
  duration: number
  message?: string
}

/** 查询错误 */
export class QueryError extends Error {
  duration: number
  constructor(message: string, duration: number) {
    super(message)
    this.name = 'QueryError'
    this.duration = duration
  }
}

/** 数据库驱动接口 */
export interface DbDriver {
  execute(connection: Record<string, unknown>, sql: string, timeout?: number, maxRows?: number): Promise<QueryResult>
}

/** 默认最大行数 */
export const DEFAULT_MAX_ROWS = 500

/** 默认查询超时（毫秒） */
export const DEFAULT_TIMEOUT = 30000

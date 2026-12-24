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

/** 错误阶段：连接建立失败，或语句执行失败 */
export type QueryErrorPhase = 'connect' | 'query'

/** 查询错误 */
export class QueryError extends Error {
  duration: number
  /** 连接建立阶段的错误应归类为 CONNECTION_ERROR，而不是按消息猜测 */
  phase: QueryErrorPhase
  constructor(message: string, duration: number, phase: QueryErrorPhase = 'query') {
    super(message)
    this.name = 'QueryError'
    this.duration = duration
    this.phase = phase
  }
}

/**
 * 数据库会话：一次连接内可执行多条语句
 * 批量执行和事务依赖同一会话，不能每条语句重建连接
 */
export interface SqlSession {
  /** 执行一条语句并返回统一结果 */
  query(sql: string, maxRows: number): Promise<QueryResult>
  /** 执行控制语句，不关心返回结果 */
  exec(sql: string): Promise<void>
  /** 关闭连接，实现必须幂等且不抛错 */
  close(): Promise<void>
}

/** 方言差异：事务语句与连通性探测语句 */
export interface SqlDialect {
  /** 连通性探测语句 */
  pingSql: string
  /** 主探测语句权限不足时的回退语句，可选 */
  pingFallbackSql?: string
  /** 开启事务 */
  beginSql: string
  /** 提交事务 */
  commitSql: string
  /** 回滚事务 */
  rollbackSql: string
  /** 是否支持事务，SQLite 内存库等场景仍支持 */
  supportsTransaction: boolean
}

/** 数据库驱动接口 */
export interface DbDriver {
  /** 方言信息 */
  readonly dialect: SqlDialect
  /** 建立会话 */
  openSession(connection: Record<string, unknown>, timeout: number): Promise<SqlSession>
}

/** 默认最大行数 */
export const DEFAULT_MAX_ROWS = 500

/** 默认查询超时（毫秒） */
export const DEFAULT_TIMEOUT = 30000

/** 通用方言默认值，`BEGIN` 语法差异由各驱动覆盖 */
export const DEFAULT_DIALECT: SqlDialect = {
  pingSql: 'SELECT 1',
  beginSql: 'BEGIN',
  commitSql: 'COMMIT',
  rollbackSql: 'ROLLBACK',
  supportsTransaction: true,
}

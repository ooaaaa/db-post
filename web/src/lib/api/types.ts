// 数据库连接配置
export interface Connection {
  id: string
  name: string
  host: string
  port: number
  database: string
  user: string
  password: string
  ssl?: boolean
  createdAt: number
}

// SQL 执行请求
export interface SQLRequest {
  connection: Omit<Connection, 'id' | 'name' | 'createdAt'>
  sql: string
}

// 列信息
export interface Column {
  name: string
  dataType: string
}

// SQL 执行响应（成功）
export interface SQLResponse {
  columns: Column[]
  rows: Record<string, unknown>[]
  rowCount: number
  /** 数据库返回的命令类型，如 SELECT、UPDATE、CREATE */
  command?: string
  totalFetched: number
  truncated: boolean
  duration: number
  message?: string
}

// 错误响应
export interface APIError {
  error: {
    code: 'CONNECTION_FAILED' | 'QUERY_ERROR' | 'TIMEOUT' | 'UNAUTHORIZED'
    message: string
    detail?: string
  }
  duration?: number
}

// 查询历史记录
export interface QueryRecord {
  id: string
  sql: string
  executedAt: number
  duration: number
  rowCount: number
  error?: string
}

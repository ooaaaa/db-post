import { request } from '../api/client'
import type { Connection } from '../store'
import type { SQLResponse } from '../api/types'

// 构建连接参数（排除前端专用字段）
function buildConnectionParams(connection: Connection) {
  return {
    host: connection.host,
    port: connection.port,
    database: connection.database,
    user: connection.user,
    password: connection.password,
  }
}

export const postgres = {
  // 执行 SQL
  query: (connection: Connection, sql: string) =>
    request<SQLResponse>('api/postgres/sql', { 
      connection: buildConnectionParams(connection), 
      sql 
    }),

  // 测试连接
  ping: async (connection: Connection): Promise<{ ok: boolean; message?: string }> => {
    try {
      await request<SQLResponse>('api/postgres/sql', { 
        connection: buildConnectionParams(connection), 
        sql: 'SELECT 1' 
      })
      return { ok: true }
    } catch (error) {
      return { 
        ok: false, 
        message: error instanceof Error ? error.message : '连接失败' 
      }
    }
  },
}

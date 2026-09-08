declare module 'oracledb' {
  export const OUT_FORMAT_OBJECT: number
  export function getConnection(config: {
    user: string
    password: string
    connectString: string
  }): Promise<OracleConnection>

  interface OracleConnection {
    execute(sql: string, binds?: unknown[], options?: {
      outFormat?: number
      maxRows?: number
    }): Promise<OracleResult>
    close(): Promise<void>
  }

  interface OracleResult {
    metaData?: { name: string; dbType?: number }[]
    rows?: Record<string, unknown>[]
    rowsAffected?: number
  }

  const _default: {
    OUT_FORMAT_OBJECT: number
    getConnection: typeof getConnection
  }
  export default _default
}

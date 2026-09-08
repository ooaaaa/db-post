/**
 * 数据库适配层统一出口
 */

// 核心类型
export type {
  DbType,
  Connection,
  ConnectionBase,
  PostgresConnection,
  MySQLConnection,
  SQLiteConnection,
  MSSQLConnection,
  OracleConnection,
  SafeMode,
  SqlDialect,
  AdapterCapabilities,
  DatabaseAdapter,
  SqlResult,
  DbObject,
  ColumnInfo,
  IndexInfo,
  ConstraintInfo,
  TriggerInfo,
  ObjectType,
} from './types'

// 注册表
export { registerAdapter, getAdapter, getRegisteredDbTypes } from './registry'

// 注册所有 adapter
import { registerAdapter } from './registry'
import { postgresAdapter } from './postgres'
import { mysqlAdapter } from './mysql'
import { sqliteAdapter } from './sqlite'
import { mssqlAdapter } from './mssql'
import { oracleAdapter } from './oracle'

registerAdapter(postgresAdapter)
registerAdapter(mysqlAdapter)
registerAdapter(sqliteAdapter)
registerAdapter(mssqlAdapter)
registerAdapter(oracleAdapter)

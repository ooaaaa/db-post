/**
 * 数据库适配层核心类型定义
 * 所有 UI 组件只依赖此文件的接口，不直接引用具体数据库实现
 */

// ===== 数据库类型标识 =====

export type DbType = 'postgres' | 'mysql' | 'sqlite' | 'mssql' | 'oracle'

// ===== 连接配置（联合类型） =====

/** 连接基础字段（所有数据库共用） */
export interface ConnectionBase {
  id: string
  name: string
  dbType: DbType
  color?: string
  createdAt: number
  folderId?: string
  sortOrder?: number
  /** 安全模式：readonly=只允许 SELECT，safe=确认写操作，off=不拦截 */
  safeMode?: SafeMode
}

export type SafeMode = 'readonly' | 'safe' | 'off'

/** PostgreSQL 连接 */
export interface PostgresConnection extends ConnectionBase {
  dbType: 'postgres'
  host: string
  port: number
  database: string
  user: string
  password: string
  ssl?: boolean
}

/** MySQL 连接 */
export interface MySQLConnection extends ConnectionBase {
  dbType: 'mysql'
  host: string
  port: number
  database: string
  user: string
  password: string
  ssl?: boolean
  charset?: string
}

/** SQLite 连接 */
export interface SQLiteConnection extends ConnectionBase {
  dbType: 'sqlite'
  path: string
  mode?: 'readonly' | 'readwrite' | 'memory'
}

/** SQL Server 连接 */
export interface MSSQLConnection extends ConnectionBase {
  dbType: 'mssql'
  host: string
  port: number
  database: string
  user: string
  password: string
  encrypt?: boolean
  trustServerCertificate?: boolean
  instanceName?: string
}

/** Oracle 连接 */
export interface OracleConnection extends ConnectionBase {
  dbType: 'oracle'
  host: string
  port: number
  user: string
  password: string
  sid?: string
  serviceName?: string
  connectString?: string
}

/** 连接联合类型 */
export type Connection =
  | PostgresConnection
  | MySQLConnection
  | SQLiteConnection
  | MSSQLConnection
  | OracleConnection

// ===== SQL 方言 =====

export interface SqlDialect {
  /** 标识符引号包裹：PG/Oracle "name"，MySQL `name`，MSSQL [name] */
  quoteIdentifier(name: string): string
  /** 构建分页 SQL：在原 SQL 上追加 LIMIT/TOP/FETCH */
  buildLimit(sql: string, limit: number, offset: number): string
  /** 检测 SQL 是否已有行数限制 */
  hasLimitClause(sql: string): boolean
  /** 转文本类型表达式：PG col::text，MySQL CAST(col AS CHAR) */
  buildCastToText(column: string): string
  /** 模糊搜索表达式：PG 用 ILIKE，其他用 LIKE */
  buildLike(expression: string, pattern: string): string
  /** 测试连接的 SQL */
  testSql: string
  /** sql-formatter 方言标识 */
  formatterDialect: 'postgresql' | 'mysql' | 'sqlite' | 'transactsql' | 'plsql'
  /** CodeMirror SQL 方言 */
  editorDialect: 'PostgreSQL' | 'MySQL' | 'SQLite' | 'MSSQL' | 'PLSQL'
  /** 语句分隔符 */
  statementSeparator: string
}

// ===== 适配器能力 =====

export interface AdapterCapabilities {
  /** 是否支持 schema 概念 */
  supportsSchema: boolean
  /** 默认 schema（PG: public, MSSQL: dbo, Oracle: 用户名） */
  defaultSchema?: string
  /** 支持的对象类型列表 */
  supportedObjectTypes: ObjectType[]
  /** 数据库主版本号 */
  version: number
  /** 完整版本字符串 */
  versionString: string
}

// ===== 对象类型 =====

export type ObjectType =
  | 'table'
  | 'view'
  | 'materialized_view'
  | 'foreign_table'
  | 'function'
  | 'procedure'
  | 'trigger'
  | 'sequence'
  | 'type'
  | 'extension'
  | 'event'

// ===== 查询结果 =====

export interface SqlResult {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  command?: string
  duration: number
  totalFetched?: number
  truncated?: boolean
  message?: string
}

// ===== 元数据类型 =====

export interface DbObject {
  type: ObjectType
  schema: string
  name: string
  comment?: string
  rowCount?: number
  modifiedAt?: string
  // 函数特有
  arguments?: string
  returnType?: string
  language?: string
  // 触发器特有
  tableName?: string
  event?: string
  // 类型特有
  typeCategory?: string
}

export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
  isForeignKey: boolean
  foreignKeyRef?: { table: string; column: string }
  isUnique: boolean
  hasIndex: boolean
  comment: string | null
  ordinalPosition: number
}

export interface IndexInfo {
  name: string
  type: string
  columns: string[]
  definition: string
  isUnique: boolean
}

export interface ConstraintInfo {
  name: string
  type: 'PRIMARY KEY' | 'FOREIGN KEY' | 'UNIQUE' | 'CHECK' | 'EXCLUDE'
  columns: string[]
  definition?: string
  foreignTable?: string
  foreignColumns?: string[]
}

export interface TriggerInfo {
  name: string
  tableName: string
  event: string
  timing: string
  definition: string
}

// ===== 数据库适配器接口 =====

export interface DatabaseAdapter {
  /** 数据库类型标识 */
  dbType: DbType
  /** SQL 方言 */
  dialect: SqlDialect

  // === 连接 ===
  testConnection(conn: Connection): Promise<void>
  detectCapabilities(conn: Connection): Promise<AdapterCapabilities>

  // === SQL 执行 ===
  executeSql(conn: Connection, sql: string): Promise<SqlResult>

  // === 元数据查询 ===
  fetchSchemas(conn: Connection): Promise<string[]>
  fetchAllObjects(conn: Connection, schema?: string): Promise<DbObject[]>
  fetchColumns(conn: Connection, table: string, schema?: string): Promise<ColumnInfo[]>
  fetchIndexes(conn: Connection, table: string, schema?: string): Promise<IndexInfo[]>
  fetchDDL(conn: Connection, table: string, schema?: string): Promise<string>

  // === 类型系统 ===
  getTypeColor(type: string): string
}

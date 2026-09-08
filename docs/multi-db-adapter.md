# 多关系型数据库适配方案

> 本文档描述 DBX 支持多种关系型数据库的架构设计、差异对比和实施计划。

## 目标数据库

| 数据库 | 定位 | 优先级 | 后端 SDK |
|--------|------|--------|----------|
| PostgreSQL | 已实现 | - | `pg` |
| MySQL (含 MariaDB) | 最大用户基数 | P0 | `mysql2` |
| SQLite | 本地/嵌入式 | P1 | `better-sqlite3` |
| SQL Server | 企业级 Windows 生态 | P2 | `mssql` (基于 tedious) |
| Oracle | 企业级传统场景 | P3 | `oracledb` (Thin 模式) |

---

## 架构设计

### 整体分层

```
┌─────────────────────────────────────────────────────────┐
│  前端 UI 组件（表浏览、SQL 编辑器、侧边栏）              │
│  只依赖 DatabaseAdapter 接口，不感知具体数据库            │
└────────────────────────┬────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│  web/src/lib/adapters/                                   │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐   │
│  │ postgres │ │  mysql   │ │  sqlite  │ │  mssql   │   │
│  │ adapter  │ │ adapter  │ │ adapter  │ │ adapter  │   │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘   │
└────────────────────────┬────────────────────────────────┘
                         │ HTTP
┌────────────────────────▼────────────────────────────────┐
│  service/src/drivers/                                    │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐   │
│  │ postgres │ │  mysql   │ │  sqlite  │ │  mssql   │   │
│  │  driver  │ │  driver  │ │  driver  │ │  driver  │   │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘   │
└─────────────────────────────────────────────────────────┘
```

### 目录结构

```
service/src/
├── drivers/
│   ├── types.ts              # DbDriver 接口 + QueryResult 类型
│   ├── postgres.ts           # PostgreSQL driver
│   ├── mysql.ts              # MySQL driver
│   ├── sqlite.ts             # SQLite driver
│   ├── mssql.ts              # SQL Server driver
│   └── oracle.ts             # Oracle driver
├── routes/
│   └── sql.ts                # 统一路由 POST /api/{dbType}/sql
└── index.ts

web/src/lib/
├── adapters/
│   ├── types.ts              # DatabaseAdapter + SqlDialect + Capabilities 接口
│   ├── registry.ts           # adapter 注册表，根据 dbType 获取对应 adapter
│   ├── postgres/
│   │   ├── index.ts
│   │   ├── adapter.ts        # 实现 DatabaseAdapter
│   │   ├── metadata.ts       # PG 元数据查询 SQL
│   │   ├── dialect.ts        # PG SQL 方言
│   │   ├── capabilities.ts   # PG 能力检测
│   │   ├── type-colors.ts    # PG 类型配色
│   │   └── object-types.ts   # PG 对象类型配置
│   ├── mysql/
│   │   ├── index.ts
│   │   ├── adapter.ts
│   │   ├── metadata.ts
│   │   ├── dialect.ts
│   │   ├── capabilities.ts
│   │   ├── type-colors.ts
│   │   └── object-types.ts
│   ├── sqlite/
│   │   └── ...（同上）
│   ├── mssql/
│   │   └── ...（同上）
│   └── oracle/
│       └── ...（同上）
├── api/                      # 不变，通用 HTTP 层
└── store.ts                  # Connection 加 dbType 字段
```

---

## 核心接口定义

### 后端 DbDriver

```typescript
// service/src/drivers/types.ts

/** 数据库类型标识 */
type DbType = 'postgres' | 'mysql' | 'sqlite' | 'mssql' | 'oracle'

/** 查询结果（统一格式） */
interface QueryResult {
  columns: { name: string; dataType: string }[]
  rows: Record<string, unknown>[]
  rowCount: number
  totalFetched: number
  truncated: boolean
  duration: number
  message?: string
}

/** 查询错误 */
class QueryError extends Error {
  duration: number
  constructor(message: string, duration: number) { ... }
}

/** 数据库驱动接口 */
interface DbDriver {
  execute(connection: ConnectionParams, sql: string): Promise<QueryResult>
}
```

注意事项：
- 移除 PG 特有的 `dataTypeID`（OID），改为通用的 `dataType`（字符串类型名）
- 各 driver 负责将 SDK 原始结果转换为统一的 `QueryResult`


### 前端 DatabaseAdapter

```typescript
// web/src/lib/adapters/types.ts

type DbType = 'postgres' | 'mysql' | 'sqlite' | 'mssql' | 'oracle'

/** 适配器能力声明 */
interface AdapterCapabilities {
  /** 是否支持 schema 概念 */
  supportsSchema: boolean
  /** 默认 schema 名（PG: public, MSSQL: dbo, Oracle: 用户名） */
  defaultSchema?: string
  /** 支持的对象类型 */
  supportedObjectTypes: ObjectType[]
  /** 数据库版本号 */
  version: number
  /** 完整版本字符串 */
  versionString: string
}

/** SQL 方言 */
interface SqlDialect {
  /** 标识符引号：PG/SQLite/Oracle 用双引号，MySQL 用反引号，MSSQL 用方括号 */
  quoteIdentifier(name: string): string
  /** 分页语法 */
  buildLimit(sql: string, limit: number, offset: number): string
  /** 转文本类型（用于模糊搜索）：PG 用 ::text，MySQL 用 CAST(col AS CHAR) */
  buildCastToText(column: string): string
  /** 模糊搜索表达式：PG 用 ILIKE，其他用 LIKE */
  buildLike(column: string, pattern: string): string
  /** 测试连接的 SQL：Oracle 用 SELECT 1 FROM DUAL */
  testSql: string
  /** sql-formatter 方言标识 */
  formatterDialect: 'postgresql' | 'mysql' | 'sqlite' | 'transactsql' | 'plsql'
  /** CodeMirror 方言 */
  editorDialect: 'PostgreSQL' | 'MySQL' | 'SQLite' | 'MSSQL' | 'PLSQL'
  /** 语句分隔符 */
  statementSeparator: string
}

/** 数据库适配器接口 */
interface DatabaseAdapter {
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
```

### 连接配置（联合类型）

```typescript
// web/src/lib/store.ts

/** 基础连接字段 */
interface ConnectionBase {
  id: string
  name: string
  dbType: DbType
  color?: string
  createdAt: number
  folderId?: string
  sortOrder?: number
}

/** PostgreSQL 连接 */
interface PostgresConnection extends ConnectionBase {
  dbType: 'postgres'
  host: string
  port: number       // 默认 5432
  database: string
  user: string
  password: string
  ssl?: boolean
}

/** MySQL 连接 */
interface MySQLConnection extends ConnectionBase {
  dbType: 'mysql'
  host: string
  port: number       // 默认 3306
  database: string
  user: string
  password: string
  ssl?: boolean
  charset?: string   // 默认 utf8mb4
}

/** SQLite 连接 */
interface SQLiteConnection extends ConnectionBase {
  dbType: 'sqlite'
  path: string       // 数据库文件路径
  mode?: 'readonly' | 'readwrite' | 'memory'
}

/** SQL Server 连接 */
interface MSSQLConnection extends ConnectionBase {
  dbType: 'mssql'
  host: string
  port: number       // 默认 1433
  database: string
  user: string
  password: string
  encrypt?: boolean
  trustServerCertificate?: boolean
  instanceName?: string
}

/** Oracle 连接 */
interface OracleConnection extends ConnectionBase {
  dbType: 'oracle'
  host: string
  port: number       // 默认 1521
  user: string
  password: string
  // 二选一
  sid?: string
  serviceName?: string
  connectString?: string  // TNS 格式，优先使用
}

/** 联合类型 */
type Connection =
  | PostgresConnection
  | MySQLConnection
  | SQLiteConnection
  | MSSQLConnection
  | OracleConnection
```

---

## API 路由设计

### 当前

```
POST /api/sql  → PostgreSQL only
```

### 调整后

```
POST /api/{dbType}/sql  → 根据 dbType 分发到对应 driver
```

示例：
- `POST /api/postgres/sql`
- `POST /api/mysql/sql`
- `POST /api/sqlite/sql`
- `POST /api/mssql/sql`
- `POST /api/oracle/sql`

请求体保持一致结构，`connection` 字段根据 dbType 含不同参数：

```json
{
  "connection": { "host": "...", "port": 3306, ... },
  "sql": "SELECT * FROM users LIMIT 10"
}
```

向后兼容：保留 `/api/sql` 作为 `/api/postgres/sql` 的别名，过渡期后废弃。


---

## 各数据库差异对照表

### 1. 连接参数

| 维度 | PostgreSQL | MySQL | SQLite | SQL Server | Oracle |
|------|-----------|-------|--------|------------|--------|
| host/port | 默认 5432 | 默认 3306 | 无 | 默认 1433 | 默认 1521 |
| 数据库标识 | database | database | 文件路径 | database | SID / Service Name |
| 认证方式 | user + password | user + password | 无 | user + password / Windows Auth | user + password |
| SSL | ssl 对象 | ssl 对象 | 无 | encrypt + trustServerCertificate | 无 |
| 特殊参数 | - | charset | mode (readonly/readwrite) | instanceName | connectString (TNS) |

### 2. Schema 支持

| 维度 | PostgreSQL | MySQL | SQLite | SQL Server | Oracle |
|------|-----------|-------|--------|------------|--------|
| 是否有 Schema | 有 | 无（database=schema） | 无 | 有 | 有（=用户名） |
| 默认 Schema | public | - | - | dbo | 当前用户 |
| 对象全名格式 | schema.table | database.table | table | schema.table | owner.table |
| UI 树层级 | conn→schema→type→obj | conn→type→obj | conn→type→obj | conn→schema→type→obj | conn→schema→type→obj |

### 3. 对象类型支持

| 对象类型 | PostgreSQL | MySQL | SQLite | SQL Server | Oracle |
|---------|-----------|-------|--------|------------|--------|
| table | Y | Y | Y | Y | Y |
| view | Y | Y | Y | Y | Y |
| materialized_view | Y (9.3+) | N | N | Y (indexed view) | Y |
| foreign_table | Y | N | N | Y | Y |
| function | Y | Y | N | Y | Y |
| procedure | Y (11+) | Y | N | Y | Y |
| trigger | Y | Y | Y | Y | Y |
| sequence | Y | N | N | Y (2012+) | Y |
| type (自定义) | Y | N | N | Y | Y |
| extension | Y | N | N | N | N |
| event/job | N | Y (EVENT) | N | Y (Agent Job) | Y (DBMS_SCHEDULER) |

### 4. SQL 方言

| 维度 | PostgreSQL | MySQL | SQLite | SQL Server | Oracle |
|------|-----------|-------|--------|------------|--------|
| 标识符引号 | `"双引号"` | `` `反引号` `` | `"双引号"` | `[方括号]` | `"双引号"` |
| 分页 | LIMIT n OFFSET m | LIMIT n OFFSET m | LIMIT n OFFSET m | OFFSET m ROWS FETCH NEXT n ROWS ONLY | OFFSET m ROWS FETCH NEXT n ROWS ONLY (12c+) |
| 模糊搜索 | ILIKE | LIKE（默认不区分大小写） | LIKE（区分大小写） | LIKE（取决于 collation） | LIKE（区分大小写） |
| 转文本 | col::text | CAST(col AS CHAR) | CAST(col AS TEXT) | CAST(col AS NVARCHAR(MAX)) | TO_CHAR(col) |
| RETURNING | INSERT ... RETURNING * | 无 | RETURNING * (3.35+) | OUTPUT inserted.* | RETURNING ... INTO |
| UPSERT | ON CONFLICT DO UPDATE | ON DUPLICATE KEY UPDATE | ON CONFLICT DO UPDATE | MERGE INTO | MERGE INTO |
| 注释 | COMMENT ON | 建表时 COMMENT 'x' | 无 | sp_addextendedproperty | COMMENT ON |
| 布尔 | true/false | 0/1 | 0/1 | 0/1 (BIT) | 0/1 |
| 测试连接 | SELECT 1 | SELECT 1 | SELECT 1 | SELECT 1 | SELECT 1 FROM DUAL |

### 5. 元数据查询方式

| 信息 | PostgreSQL | MySQL | SQLite | SQL Server | Oracle |
|------|-----------|-------|--------|------------|--------|
| 表列表 | pg_class / information_schema | information_schema.TABLES | sqlite_master | sys.tables | USER_TABLES |
| 列信息 | information_schema.columns + pg_attribute | information_schema.COLUMNS | PRAGMA table_info(t) | sys.columns | USER_TAB_COLUMNS |
| 索引 | pg_index + pg_class | SHOW INDEX FROM t | PRAGMA index_list(t) | sys.indexes | USER_INDEXES |
| 主键 | pg_constraint | TABLE_CONSTRAINTS | PRAGMA table_info (pk列) | sys.key_constraints | USER_CONSTRAINTS |
| 外键 | referential_constraints | 同左 | PRAGMA foreign_key_list(t) | sys.foreign_keys | USER_CONSTRAINTS |
| DDL | 手动拼接 | SHOW CREATE TABLE | sqlite_master.sql | 手动拼接 | DBMS_METADATA.GET_DDL() |
| 注释 | obj_description() | TABLE_COMMENT / COLUMN_COMMENT | 无 | sys.extended_properties | USER_TAB_COMMENTS |
| 版本 | SHOW server_version_num | SELECT VERSION() | SELECT sqlite_version() | SELECT @@VERSION | SELECT * FROM V\$VERSION |

### 6. 数据类型映射

| 类别 | PostgreSQL | MySQL | SQLite | SQL Server | Oracle |
|------|-----------|-------|--------|------------|--------|
| 整数 | int2/int4/int8/serial | TINYINT/SMALLINT/INT/BIGINT | INTEGER | TINYINT/SMALLINT/INT/BIGINT | NUMBER |
| 浮点 | real/double precision/numeric | FLOAT/DOUBLE/DECIMAL | REAL | FLOAT/DECIMAL/MONEY | NUMBER/FLOAT |
| 字符串 | varchar/text/char | VARCHAR/TEXT/CHAR/LONGTEXT | TEXT | VARCHAR/NVARCHAR/TEXT | VARCHAR2/CHAR/CLOB |
| 日期时间 | timestamp/date/time/interval | DATETIME/TIMESTAMP/DATE/TIME | TEXT (ISO) | DATETIME2/DATE/TIME | DATE/TIMESTAMP |
| 布尔 | boolean | TINYINT(1) | INTEGER | BIT | NUMBER(1) |
| 二进制 | bytea | BLOB/VARBINARY | BLOB | VARBINARY/IMAGE | RAW/BLOB |
| JSON | json/jsonb | JSON | TEXT | NVARCHAR(MAX) | JSON (21c+) |
| UUID | uuid | CHAR(36) | TEXT | UNIQUEIDENTIFIER | RAW(16) |

### 7. 编辑器配置

| 维度 | PostgreSQL | MySQL | SQLite | SQL Server | Oracle |
|------|-----------|-------|--------|------------|--------|
| CodeMirror 方言 | PostgreSQL | MySQL | SQLite | MSSQL | PLSQL |
| sql-formatter 方言 | postgresql | mysql | sqlite | transactsql | plsql |
| 语句分隔符 | ; | ; | ; | GO + ; | ; + / |

### 8. Node.js SDK 特殊事项

| 数据库 | SDK | 注意事项 |
|--------|-----|----------|
| PostgreSQL | pg | 结果含 fields[].dataTypeID (OID) |
| MySQL | mysql2 | 需 mysql2/promise；结果 fields[].type 为数字枚举 |
| SQLite | better-sqlite3 | 同步 API；本地文件访问，需处理路径权限 |
| SQL Server | mssql | 基于 tedious；结果有 recordset.columns |
| Oracle | oracledb | Thin 模式 (6.0+) 无需 Instant Client；结果 metaData[].dbType |

---

## 实施计划

### Phase 1：基础重构（为多数据库做准备）

1. 定义 `DbType`、`DatabaseAdapter`、`SqlDialect`、`AdapterCapabilities` 接口
2. `Connection` 类型改为联合类型，新增 `dbType` 字段
3. 将 `web/src/lib/postgres/` 包装为第一个 adapter 实现
4. 后端路由从 `/api/sql` 改为 `/api/{dbType}/sql`，保留旧路由兼容
5. 前端 `sql-rewriter.ts` 中硬编码的 PG 语法改为通过 dialect 调用
6. 连接表单根据 dbType 动态渲染不同字段

### Phase 2：MySQL 适配 (P0)

1. 后端：实现 mysql driver（mysql2）
2. 前端：实现 mysql adapter（metadata + dialect + type-colors + object-types）
3. 前端：MySQL 连接表单（多 charset 选项）
4. 编辑器：切换 MySQL 方言 + 补全关键字
5. 验证：Docker 启动 MySQL 容器，跑通完整流程

### Phase 3：SQLite 适配 (P1)

1. 后端：实现 sqlite driver（better-sqlite3，注意同步 API 封装）
2. 前端：实现 sqlite adapter（PRAGMA 系列元数据查询）
3. 前端：SQLite 连接表单（文件路径 + mode 选择）
4. 特殊处理：无 schema 层级、无函数/存储过程、DDL 直接从 sqlite_master 读取
5. 安全：后端限制可访问的文件路径范围

### Phase 4：SQL Server 适配 (P2)

1. 后端：实现 mssql driver
2. 前端：实现 mssql adapter（sys.* 系统视图查询）
3. 前端：SQL Server 连接表单（instanceName、encrypt 等选项）
4. 方言处理：方括号引号、TOP/OFFSET-FETCH 分页、GO 分隔符

### Phase 5：Oracle 适配 (P3)

1. 后端：实现 oracle driver（oracledb Thin 模式）
2. 前端：实现 oracle adapter（USER_* / ALL_* 视图查询）
3. 前端：Oracle 连接表单（SID vs Service Name vs TNS）
4. 方言处理：DUAL 表、ROWNUM/FETCH FIRST、/ 分隔符

---

## 非关系型数据库规划（仅记录，暂不实现）

后续需要支持的非关系型数据库，每个独立一套前后端代码：

| 类型 | 数据库 | 交互形态 |
|------|--------|----------|
| KV 存储 | Redis | 键浏览器 + 命令行 + TTL 管理 |
| 搜索引擎 | Elasticsearch | 索引管理 + DSL 查询编辑器 + Mapping 查看 |
| 消息队列 | RabbitMQ / Kafka | Topic/Queue 列表 + 消息预览 + 消费组状态 |
| 文档数据库 | MongoDB | 集合浏览 + JSON 文档编辑 + 聚合管道 |

这些与关系型数据库的 UI 交互完全不同，不共用 `DatabaseAdapter` 接口，各自独立模块：

```
service/src/redis/       → Redis 命令桥接
service/src/es/          → ES HTTP 代理
web/src/lib/redis/       → Redis 客户端逻辑
web/src/lib/es/          → ES 客户端逻辑
```

---

## 设计原则

1. **接口统一，实现隔离**：前端 UI 只依赖 `DatabaseAdapter` 接口，各数据库 adapter 独立实现
2. **方言不硬编码**：所有 SQL 方言相关的内容（引号、分页、类型转换）通过 `SqlDialect` 获取
3. **能力声明驱动 UI**：侧边栏、对象类型列表、树结构层级都根据 `AdapterCapabilities` 动态渲染
4. **元数据查询各写各的**：每个数据库的系统表/视图/PRAGMA 完全不同，不做任何强行抽象
5. **后端保持极简**：driver 只负责连接 → 执行 → 返回统一格式，不做业务逻辑
6. **渐进式实施**：先重构接口，再逐个实现，每阶段可独立交付

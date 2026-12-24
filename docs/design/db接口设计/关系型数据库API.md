# 关系型数据库 API

## 要求

- **无状态**：服务端不保存连接、会话、历史，每次请求自带完整连接信息，适合分布式部署和负载均衡
- **通用性**：一个接口覆盖所有关系型数据库的所有操作场景（查询、DDL、元数据），不按场景拆分接口
- **统一响应格式**：成功和失败的响应结构固定，调用方无需按场景分别解析
- **Agent 友好**：错误码稳定、响应结构可预测、字段含义无歧义

## 支持的数据库类型

| dbType | 数据库 | 后端驱动 | 说明 |
|---|---|---|---|
| `postgres` | PostgreSQL | `pg` | 含 CockroachDB 等兼容协议的数据库 |
| `mysql` | MySQL / MariaDB | `mysql2` | 含 TiDB 等兼容协议的数据库 |
| `sqlite` | SQLite | `better-sqlite3` | 本地/嵌入式场景 |
| `mssql` | SQL Server | `mssql` (tedious) | 含 Azure SQL |
| `oracle` | Oracle Database | `oracledb` (Thin 模式) | 无需 Instant Client |

仅覆盖关系型数据库。Redis、MongoDB、Elasticsearch 等非关系型数据库不在此接口范围内，后续独立设计。

## 为什么只需要一个接口

当前 Web 前端已经证明了这一点：所有元数据查询（schema 列表、表列表、列信息、索引、DDL）都是 adapter 在前端拼好 SQL，通过 `POST /api/{dbType}/sql` 执行。

这意味着：
- 获取 schema 列表 = 执行 `SELECT schema_name FROM information_schema.schemata ...`
- 获取表列表 = 执行 `SELECT relname FROM pg_class ...`
- 获取表结构 = 执行 `SELECT column_name, data_type ... FROM information_schema.columns ...`
- 获取 DDL = 执行一系列查询并在客户端拼装

Service 不需要为每种元数据操作提供专用接口。**SQL 本身就是通用接口**。客户端（Agent 或 Web）负责构造正确的 SQL，Service 只负责安全地执行并返回结果。

如果未来确实需要便捷的元数据接口（比如 `GET /api/postgres/schemas`），可以在网关层或客户端 SDK 中基于同一个 SQL 接口封装，Service 核心保持极简。

## 接口定义

### 执行 SQL

```
POST /api/sql/{dbType}
```

唯一的业务接口。`dbType` 通过 URL 路径参数传递，便于网关路由、日志审计和监控分流。

#### Path 参数

| 参数 | 值 |
|---|---|
| `dbType` | `postgres` / `mysql` / `sqlite` / `mssql` / `oracle` |

#### 认证

```
Authorization: Bearer <DBX_TOKEN>
Content-Type: application/json
```

#### 请求体

```json
{
  "connection": {
    "host": "127.0.0.1",
    "port": 5432,
    "database": "postgres",
    "user": "postgres",
    "password": "postgres"
  },
  "sql": "SELECT * FROM users LIMIT 10",
  "timeout": 30000,
  "maxRows": 500
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | 连接参数，结构随 `dbType` 变化，见下方定义 |
| `sql` | `string` | 是 | 要执行的 SQL 语句 |
| `timeout` | `number` | 否 | 查询超时（毫秒），默认 30000，最大 300000 |
| `maxRows` | `number` | 否 | 最大返回行数，默认 500，最大 10000 |

#### 连接参数定义

**PostgreSQL** (`dbType: "postgres"`)

```json
{
  "host": "127.0.0.1",
  "port": 5432,
  "database": "postgres",
  "user": "postgres",
  "password": "postgres",
  "ssl": false
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `host` | `string` | 是 | - |
| `port` | `number` | 否 | `5432` |
| `database` | `string` | 是 | - |
| `user` | `string` | 是 | - |
| `password` | `string` | 是 | - |
| `ssl` | `boolean` | 否 | `false` |

**MySQL** (`dbType: "mysql"`)

```json
{
  "host": "127.0.0.1",
  "port": 3306,
  "database": "mydb",
  "user": "root",
  "password": "root",
  "charset": "utf8mb4"
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `host` | `string` | 是 | - |
| `port` | `number` | 否 | `3306` |
| `database` | `string` | 是 | - |
| `user` | `string` | 是 | - |
| `password` | `string` | 是 | - |
| `charset` | `string` | 否 | `utf8mb4` |
| `ssl` | `boolean` | 否 | `false` |

**SQLite** (`dbType: "sqlite"`)

```json
{
  "path": "/data/app.db",
  "mode": "readwrite"
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `path` | `string` | 是 | - |
| `mode` | `string` | 否 | `readwrite`，可选 `readonly` / `readwrite` / `memory` |

**SQL Server** (`dbType: "mssql"`)

```json
{
  "host": "127.0.0.1",
  "port": 1433,
  "database": "master",
  "user": "sa",
  "password": "password",
  "encrypt": false,
  "trustServerCertificate": true
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `host` | `string` | 是 | - |
| `port` | `number` | 否 | `1433` |
| `database` | `string` | 是 | - |
| `user` | `string` | 是 | - |
| `password` | `string` | 是 | - |
| `encrypt` | `boolean` | 否 | `false` |
| `trustServerCertificate` | `boolean` | 否 | `true` |
| `instanceName` | `string` | 否 | - |

**Oracle** (`dbType: "oracle"`)

```json
{
  "host": "127.0.0.1",
  "port": 1521,
  "user": "system",
  "password": "oracle",
  "serviceName": "ORCL"
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `host` | `string` | 条件必填 | - |
| `port` | `number` | 否 | `1521` |
| `user` | `string` | 是 | - |
| `password` | `string` | 是 | - |
| `serviceName` | `string` | 条件必填 | 与 `sid`、`connectString` 三选一 |
| `sid` | `string` | 条件必填 | - |
| `connectString` | `string` | 条件必填 | TNS 格式，优先级最高 |

#### 成功响应 (HTTP 200)

```json
{
  "ok": true,
  "data": {
    "columns": [
      { "name": "id", "dataType": "integer" },
      { "name": "name", "dataType": "character varying" }
    ],
    "rows": [
      { "id": 1, "name": "Alice" },
      { "id": 2, "name": "Bob" }
    ],
    "rowCount": 2,
    "totalFetched": 2,
    "truncated": false,
    "duration": 12,
    "command": "SELECT"
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `ok` | `boolean` | 固定 `true` |
| `data.columns` | `{ name: string, dataType: string }[]` | 列信息。`dataType` 尽量返回可读的类型名 |
| `data.rows` | `Record<string, unknown>[]` | 结果行，key-value 对象数组 |
| `data.rowCount` | `number` | 数据库报告的影响/返回行数 |
| `data.totalFetched` | `number` | 驱动实际获取的行数（截断前） |
| `data.truncated` | `boolean` | 是否因 `maxRows` 截断 |
| `data.duration` | `number` | 执行耗时，毫秒 |
| `data.command` | `string?` | SQL 命令类型（`SELECT` / `INSERT` / `UPDATE` / `CREATE` 等），部分驱动可能不返回 |
| `data.message` | `string?` | 附加说明（如截断提示、DML 影响行数） |

#### 错误响应

所有错误使用统一结构，`ok: false` + `error` 对象：

**参数校验失败 (HTTP 400)**

```json
{
  "ok": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "请求参数校验失败",
    "details": [
      { "field": "connection.host", "message": "必填字段" },
      { "field": "sql", "message": "必填字段" }
    ]
  }
}
```

**不支持的数据库类型 (HTTP 400)**

```json
{
  "ok": false,
  "error": {
    "code": "UNSUPPORTED_DB",
    "message": "不支持的数据库类型: redis"
  }
}
```

**连接失败 (HTTP 400)**

```json
{
  "ok": false,
  "error": {
    "code": "CONNECTION_ERROR",
    "message": "连接数据库失败: Connection refused",
    "duration": 5012
  }
}
```

**查询错误 (HTTP 400)**

```json
{
  "ok": false,
  "error": {
    "code": "QUERY_ERROR",
    "message": "relation \"users\" does not exist",
    "duration": 8
  }
}
```

**查询超时 (HTTP 408)**

```json
{
  "ok": false,
  "error": {
    "code": "QUERY_TIMEOUT",
    "message": "查询超时（30000ms）",
    "duration": 30000
  }
}
```

**认证失败 (HTTP 401)**

```json
{
  "ok": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "认证失败"
  }
}
```

**服务端错误 (HTTP 500)**

```json
{
  "ok": false,
  "error": {
    "code": "INTERNAL_ERROR",
    "message": "服务端内部错误"
  }
}
```

#### 错误码汇总

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 请求参数校验失败 |
| `UNSUPPORTED_DB` | 400 | 不支持的 dbType |
| `CONNECTION_ERROR` | 400 | 数据库连接失败（超时、拒绝、认证错误） |
| `QUERY_ERROR` | 400 | SQL 执行错误（语法、权限、对象不存在） |
| `QUERY_TIMEOUT` | 408 | 查询超时 |
| `UNAUTHORIZED` | 401 | Token 无效或缺失 |
| `INTERNAL_ERROR` | 500 | 服务端未预期错误 |

## 使用示例

### 基础查询

```bash
curl -X POST http://127.0.0.1:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 5432, "database": "postgres", "user": "postgres", "password": "postgres" },
    "sql": "SELECT * FROM users LIMIT 10"
  }'
```

### 获取 schema 列表（PostgreSQL）

```bash
curl -X POST http://127.0.0.1:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 5432, "database": "postgres", "user": "postgres", "password": "postgres" },
    "sql": "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('\''pg_catalog'\'', '\''information_schema'\'', '\''pg_toast'\'') ORDER BY schema_name"
  }'
```

### 获取表列表（MySQL）

```bash
curl -X POST http://127.0.0.1:3901/api/sql/mysql \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 3306, "database": "mydb", "user": "root", "password": "root" },
    "sql": "SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS, TABLE_COMMENT FROM information_schema.TABLES WHERE TABLE_SCHEMA = '\''mydb'\'' ORDER BY TABLE_NAME"
  }'
```

### 执行 DDL

```bash
curl -X POST http://127.0.0.1:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 5432, "database": "postgres", "user": "postgres", "password": "postgres" },
    "sql": "CREATE TABLE IF NOT EXISTS logs (id serial PRIMARY KEY, message text, created_at timestamptz DEFAULT now())"
  }'
```

### 自定义超时和行数限制

```bash
curl -X POST http://127.0.0.1:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 5432, "database": "postgres", "user": "postgres", "password": "postgres" },
    "sql": "SELECT * FROM big_table",
    "timeout": 60000,
    "maxRows": 5000
  }'
```

### 测试连接

```bash
curl -X POST http://127.0.0.1:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 5432, "database": "postgres", "user": "postgres", "password": "postgres" },
    "sql": "SELECT 1"
  }'
```

## 与现有接口的关系

| 现有路径 | 状态 | 说明 |
|---|---|---|
| `POST /api/{dbType}/sql` | 废弃 | 路径格式调整为 `/api/sql/{dbType}`，过渡期保留旧路径作为别名 |
| `POST /api/sql`（旧 PG 专用） | 废弃 | 迁移完成后删除 |

路由兼容策略：新接口 `POST /api/sql/{dbType}`，旧接口 `POST /api/{dbType}/sql` 过渡期重定向到新路径，共用同一套处理逻辑。

## 安全边界

Service 在以下层面执行强制边界，不依赖客户端：

| 边界 | 行为 |
|---|---|
| 认证 | 所有业务请求必须携带有效 Bearer Token |
| 参数校验 | 使用 zod 按 dbType 严格校验连接参数和 SQL |
| 连接超时 | 默认 5 秒，连接建立失败快速返回 |
| 查询超时 | 默认 30 秒，可通过 `timeout` 字段调整，上限 5 分钟 |
| 结果限制 | 默认 500 行，可通过 `maxRows` 字段调整，上限 10000 |
| 日志脱敏 | 不记录密码和 Token；SQL 日志可配置关闭或截断 |

Service **不做** SQL 语义拦截（不拦 DROP、DELETE 等），这是客户端的责任：Web 通过 SQL Guard 防误操作，Agent 通过自身策略控制。

## dataType 规范化

当前各驱动返回的 `dataType` 不统一（PG 返回 OID 数字，MySQL 返回枚举数字，Oracle 返回 dbType 数字）。新接口要求驱动将 `dataType` 规范化为可读的类型名字符串：

| 驱动 | 当前 | 目标 |
|---|---|---|
| PostgreSQL | `"23"` (OID) | `"integer"` |
| MySQL | `"253"` (枚举) | `"varchar"` |
| SQLite | `"TEXT"` | `"TEXT"` (已经是字符串) |
| SQL Server | `"[Function: VarChar]"` | `"varchar"` |
| Oracle | `"2001"` (dbType) | `"VARCHAR2"` |

这需要各驱动在 `execute()` 中增加类型名解析逻辑。

## 后续扩展方向

以下能力可在不破坏当前接口的前提下渐进添加：

1. **批量执行**：请求体 `sql` 改为 `string | string[]`，返回 `data` 改为数组
2. **事务支持**：多条 SQL 包裹在 `BEGIN ... COMMIT` 中一次提交，由请求体 `transaction: true` 控制
3. **流式返回**：对大结果集返回 NDJSON 流，由 `Accept: application/x-ndjson` 触发
4. **连接测试专用快捷方式**：`POST /api/ping`，请求体只有 `dbType` + `connection`，内部执行 `SELECT 1`
5. **元数据便捷接口**：在网关或客户端 SDK 层封装，底层仍走 `POST /api/sql`

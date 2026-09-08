# MongoDB API

## 要求

- **无状态**：每次请求自带连接信息，服务端不维护连接池和会话
- **通用性**：一个接口覆盖所有 MongoDB 操作，直接透传数据库命令
- **统一响应格式**：与关系型数据库 API 共用 `ok` / `error` 外层结构
- **Agent 友好**：错误码稳定、响应结构可预测

## 支持的类型

| dbType | 数据库 | 后端驱动 | 说明 |
|---|---|---|---|
| `mongodb` | MongoDB | `mongodb` (官方驱动) | 含 DocumentDB 等兼容协议的实现 |

## 设计思路

MongoDB 的 **Database Command**（`db.runCommand()`）是其原生通用协议。所有操作（CRUD、聚合、索引管理、用户管理、集群运维）最终都归结为对某个数据库执行一条命令。这等同于关系型数据库中 SQL 的角色。

常见操作对应的命令：
- 查询文档 = `{ "find": "users", "filter": { "age": { "$gt": 18 } }, "limit": 10 }`
- 插入文档 = `{ "insert": "users", "documents": [...] }`
- 聚合 = `{ "aggregate": "orders", "pipeline": [...], "cursor": {} }`
- 创建索引 = `{ "createIndexes": "users", "indexes": [...] }`
- 列出集合 = `{ "listCollections": 1 }`
- 服务器状态 = `{ "serverStatus": 1 }`

Service 的职责：接收命令 + 连接信息 -> 连接 MongoDB -> `db.runCommand()` -> 返回结果 -> 断开。

## 接口定义

### 执行命令

```
POST /api/mongodb/command
```

#### 认证

```
Authorization: Bearer <DBX_TOKEN>
Content-Type: application/json
```

#### 请求体

```json
{
  "connection": {
    "url": "mongodb://127.0.0.1:27017",
    "database": "mydb"
  },
  "command": {
    "find": "users",
    "filter": { "status": "active" },
    "sort": { "createdAt": -1 },
    "limit": 10
  },
  "timeout": 30000
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | MongoDB 连接参数 |
| `command` | `object` | 是 | MongoDB 数据库命令，直接传给 `db.runCommand()` |
| `timeout` | `number` | 否 | 超时（毫秒），默认 30000，最大 300000 |

#### 连接参数

```json
{
  "url": "mongodb://127.0.0.1:27017",
  "database": "mydb",
  "username": "admin",
  "password": "secret",
  "authSource": "admin"
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `url` | `string` | 是 | 连接地址，支持 `mongodb://` 和 `mongodb+srv://` |
| `database` | `string` | 是 | 目标数据库名 |
| `username` | `string` | 否 | - |
| `password` | `string` | 否 | - |
| `authSource` | `string` | 否 | `admin`，认证数据库 |

URL 中如果已包含认证信息和数据库名，`username`/`password`/`database` 字段可省略。显式字段优先级高于 URL 中的值。

#### 成功响应 (HTTP 200)

MongoDB 命令的原始响应直接放在 `data.result` 中。

**查询结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "cursor": {
        "firstBatch": [
          { "_id": "665a...", "name": "Alice", "status": "active" },
          { "_id": "665b...", "name": "Bob", "status": "active" }
        ],
        "id": 0,
        "ns": "mydb.users"
      },
      "ok": 1
    },
    "duration": 8
  }
}
```

**写入结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "n": 1,
      "ok": 1
    },
    "duration": 3
  }
}
```

**聚合结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "cursor": {
        "firstBatch": [
          { "_id": "electronics", "totalRevenue": 125000, "count": 340 }
        ],
        "id": 0,
        "ns": "mydb.orders"
      },
      "ok": 1
    },
    "duration": 120
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `data.result` | `object` | MongoDB 命令原始返回，保持原始结构 |
| `data.duration` | `number` | 执行耗时，毫秒 |

MongoDB 命令自身返回 `ok: 0` 表示命令失败时，Service 将其翻译为 `ok: false` + `QUERY_ERROR`，与其他中间件的错误处理策略一致。调用方只需检查外层 `ok` 字段即可判断成败。

MongoDB 原始错误信息放在 `error.detail` 中：

```json
{
  "ok": false,
  "error": {
    "code": "QUERY_ERROR",
    "message": "ns not found: mydb.nonexistent",
    "detail": {
      "ok": 0,
      "errmsg": "ns not found: mydb.nonexistent",
      "code": 26,
      "codeName": "NamespaceNotFound"
    },
    "duration": 3
  }
}
```

#### 错误响应

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败 |
| `CONNECTION_ERROR` | 400 | 连接 MongoDB 失败 |
| `QUERY_ERROR` | 400 | 命令执行错误（集合不存在、权限不足等） |
| `QUERY_TIMEOUT` | 408 | 命令超时 |
| `UNAUTHORIZED` | 401 | DBX Token 无效 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 |

## 使用示例

### 查询文档

```bash
curl -X POST http://127.0.0.1:3901/api/mongodb/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "mongodb://127.0.0.1:27017", "database": "mydb" },
    "command": { "find": "users", "filter": { "status": "active" }, "limit": 10 }
  }'
```

### 插入文档

```bash
curl -X POST http://127.0.0.1:3901/api/mongodb/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "mongodb://127.0.0.1:27017", "database": "mydb" },
    "command": { "insert": "users", "documents": [{ "name": "Alice", "age": 30 }] }
  }'
```

### 聚合查询

```bash
curl -X POST http://127.0.0.1:3901/api/mongodb/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "mongodb://127.0.0.1:27017", "database": "mydb" },
    "command": {
      "aggregate": "orders",
      "pipeline": [
        { "$match": { "status": "completed" } },
        { "$group": { "_id": "$category", "total": { "$sum": "$amount" } } }
      ],
      "cursor": {}
    }
  }'
```

### 列出集合

```bash
curl -X POST http://127.0.0.1:3901/api/mongodb/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "mongodb://127.0.0.1:27017", "database": "mydb" },
    "command": { "listCollections": 1 }
  }'
```

### 列出数据库

```bash
curl -X POST http://127.0.0.1:3901/api/mongodb/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "mongodb://127.0.0.1:27017", "database": "admin" },
    "command": { "listDatabases": 1 }
  }'
```

### 测试连接

```bash
curl -X POST http://127.0.0.1:3901/api/mongodb/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "mongodb://127.0.0.1:27017", "database": "admin" },
    "command": { "ping": 1 }
  }'
```

## 安全边界

| 边界 | 行为 |
|---|---|
| 认证 | Bearer Token 校验 |
| 参数校验 | zod 校验连接参数和 command 非空 |
| 连接超时 | 默认 5 秒 |
| 命令超时 | 默认 30 秒，上限 5 分钟 |
| 危险命令 | 不拦截 dropDatabase / dropCollection 等，由客户端策略控制 |
| 日志脱敏 | 不记录密码；命令日志可配置截断 |

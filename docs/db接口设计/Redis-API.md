# Redis API

## 要求

- **无状态**：每次请求自带连接信息，服务端不维护 Redis 连接池和会话
- **通用性**：一个接口覆盖所有 Redis 操作，不按命令类型拆分接口
- **统一响应格式**：与关系型数据库 API 共用 `ok` / `error` 外层结构
- **Agent 友好**：错误码稳定、响应结构可预测

## 支持的类型

| dbType | 数据库 | 后端驱动 | 说明 |
|---|---|---|---|
| `redis` | Redis / Valkey | `ioredis` | 含 Dragonfly、KeyDB 等兼容协议的实现 |

## 设计思路

Redis 的 **原生命令** 就是通用接口，等同于关系型数据库中 SQL 的角色。所有操作（读写、管理、集群）都可以通过发送原始命令完成，不需要为 GET、SET、HGETALL 分别开接口。

Service 的职责：接收命令 + 连接信息 -> 连接 Redis -> 执行命令 -> 返回结果 -> 断开。

## 接口定义

### 执行命令

```
POST /api/redis/command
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
    "host": "127.0.0.1",
    "port": 6379,
    "password": "secret",
    "db": 0
  },
  "command": "GET",
  "args": ["user:1001"],
  "timeout": 5000
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | Redis 连接参数 |
| `command` | `string` | 是 | Redis 命令名，大小写不敏感 |
| `args` | `(string \| number)[]` | 否 | 命令参数列表，默认 `[]` |
| `timeout` | `number` | 否 | 命令超时（毫秒），默认 5000，最大 30000 |

#### 连接参数

```json
{
  "host": "127.0.0.1",
  "port": 6379,
  "password": "secret",
  "db": 0,
  "tls": false,
  "username": "default"
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `host` | `string` | 是 | - |
| `port` | `number` | 否 | `6379` |
| `password` | `string` | 否 | - |
| `db` | `number` | 否 | `0` |
| `tls` | `boolean` | 否 | `false` |
| `username` | `string` | 否 | `default`，Redis 6.0+ ACL 用户名 |

#### 成功响应 (HTTP 200)

Redis 命令返回类型多样（字符串、整数、数组、null、嵌套数组），统一包在 `data.result` 中，`data.type` 标明 RESP 类型帮助调用方解析。

**字符串结果**

```json
{
  "ok": true,
  "data": {
    "type": "string",
    "result": "hello",
    "duration": 1
  }
}
```

**整数结果**

```json
{
  "ok": true,
  "data": {
    "type": "integer",
    "result": 42,
    "duration": 1
  }
}
```

**数组结果**

```json
{
  "ok": true,
  "data": {
    "type": "array",
    "result": ["key1", "value1", "key2", "value2"],
    "duration": 2
  }
}
```

**空结果**

```json
{
  "ok": true,
  "data": {
    "type": "null",
    "result": null,
    "duration": 1
  }
}
```

**状态响应（OK、PONG 等）**

```json
{
  "ok": true,
  "data": {
    "type": "status",
    "result": "OK",
    "duration": 1
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `data.type` | `string` | 返回值类型：`string` / `integer` / `array` / `null` / `status` |
| `data.result` | `string \| number \| (string \| number \| null)[] \| null` | 命令返回值，保持 Redis 原始语义 |
| `data.duration` | `number` | 执行耗时，毫秒 |

#### 错误响应

与关系型数据库 API 共用错误结构和错误码：

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败（缺少 command 等） |
| `CONNECTION_ERROR` | 400 | 连接 Redis 失败 |
| `QUERY_ERROR` | 400 | 命令执行错误（如对错误类型执行操作） |
| `QUERY_TIMEOUT` | 408 | 命令超时 |
| `UNAUTHORIZED` | 401 | Token 无效 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 |

```json
{
  "ok": false,
  "error": {
    "code": "QUERY_ERROR",
    "message": "WRONGTYPE Operation against a key holding the wrong kind of value",
    "duration": 1
  }
}
```

## 使用示例

### 读取键值

```bash
curl -X POST http://127.0.0.1:3901/api/redis/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 6379, "db": 0 },
    "command": "GET",
    "args": ["user:1001"]
  }'
```

### 写入键值

```bash
curl -X POST http://127.0.0.1:3901/api/redis/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 6379, "db": 0 },
    "command": "SET",
    "args": ["user:1001", "{\"name\":\"Alice\"}", "EX", 3600]
  }'
```

### 扫描键空间

```bash
curl -X POST http://127.0.0.1:3901/api/redis/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 6379, "db": 0 },
    "command": "SCAN",
    "args": [0, "MATCH", "user:*", "COUNT", 100]
  }'
```

### 查看服务器信息

```bash
curl -X POST http://127.0.0.1:3901/api/redis/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 6379 },
    "command": "INFO",
    "args": ["server"]
  }'
```

### 测试连接

```bash
curl -X POST http://127.0.0.1:3901/api/redis/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "host": "127.0.0.1", "port": 6379 },
    "command": "PING"
  }'
```

## 安全边界

| 边界 | 行为 |
|---|---|
| 认证 | Bearer Token 校验 |
| 参数校验 | zod 校验连接参数和 command 非空 |
| 连接超时 | 默认 3 秒 |
| 命令超时 | 默认 5 秒，上限 30 秒 |
| 危险命令 | 不拦截 FLUSHALL / FLUSHDB / KEYS 等，由客户端策略控制 |
| 日志脱敏 | 不记录密码；命令日志可配置截断 |

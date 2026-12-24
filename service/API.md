# DBX Service HTTP API

DBX Service 将数据库原生协议转换为 HTTP。该 API 是 Agent 的第一等接口，也是 Web 客户端访问数据库的统一入口。

## 基本信息

| 项 | 当前值 |
|---|---|
| Base URL | `http://localhost:3901` |
| 健康检查 | `GET /api/health` |
| 鉴权校验 | `GET /api/auth/verify` |
| 连接测试 | `POST /api/ping` |
| 认证方式 | `Authorization: Bearer <token>` |
| 端口环境变量 | `PORT`，默认 `3901` |
| Token 环境变量 | `DBX_TOKEN`，必填，未设置时服务拒绝启动 |

Token 没有默认值。建议使用至少 8 位随机字符串，例如 `DBX_TOKEN=$(openssl rand -hex 16) db-post`。

## 接口总览

| 分类 | 路径 | 覆盖数据源 |
|---|---|---|
| 鉴权校验 | `GET /api/auth/verify` | - |
| 关系型数据库 | `POST /api/sql/{dbType}` | PostgreSQL、MySQL、SQLite、SQL Server、Oracle |
| 连接测试 | `POST /api/ping` | 同上 |
| Redis | `POST /api/redis/command` | Redis、Valkey、Dragonfly、KeyDB |
| MongoDB | `POST /api/mongodb/command` | MongoDB、DocumentDB |
| Neo4j | `POST /api/neo4j/cypher` | Neo4j、Memgraph |
| Elasticsearch | `POST /api/elasticsearch/request` | Elasticsearch、OpenSearch |
| HBase | `POST /api/hbase/action` | HBase |
| Milvus | `POST /api/milvus/action` | Milvus、Zilliz Cloud |
| 消息队列 | `POST /api/mq/{mqType}/admin`、`POST /api/mq/{mqType}/message` | Kafka、RabbitMQ、RocketMQ |

所有接口使用 zod 严格校验请求参数，统一响应结构。

## 统一响应格式

成功：

```json
{ "ok": true, "data": { ... } }
```

失败：

```json
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "...", "duration": 12, "details": [...] } }
```

## 全局错误码

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败，`error.details` 含字段级错误 |
| `UNSUPPORTED_TYPE` | 400 | 不支持的 dbType / mqType |
| `CONNECTION_ERROR` | 400 | 连接目标系统失败 |
| `QUERY_ERROR` | 400 | 操作执行错误 |
| `QUERY_TIMEOUT` | 408 | 操作超时 |
| `UNAUTHORIZED` | 401 | Token 无效或缺失 |
| `RATE_LIMITED` | 429 | 认证失败次数过多，需等待窗口结束；响应头 `Retry-After` 给出秒数 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 |

## 健康检查

```http
GET /api/health
```

无需认证。返回已加载的驱动列表。

## 鉴权校验

```http
GET /api/auth/verify
```

需要认证。Token 有效时返回：

```json
{ "ok": true, "data": { "valid": true } }
```

Token 无效或缺失时返回 `401`，`error.code` 为 `UNAUTHORIZED`；同一来源 1 小时内失败 5 次后返回 `429`，`error.code` 为 `RATE_LIMITED`。Web 客户端在保存 Token 前调用该接口校验，避免把错误 Token 写入本地。

## 关系型数据库

```http
POST /api/sql/{dbType}
```

### dbType

`postgres`、`mysql`、`sqlite`、`mssql`、`oracle`

### 请求体

```json
{
  "connection": { ... },
  "sql": "SELECT 1",
  "timeout": 30000,
  "maxRows": 500,
  "transaction": false
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | object | 是 | 按 dbType 不同结构 |
| `sql` | `string \| string[]` | 是 | 单条或多条 SQL |
| `timeout` | number | 否 | 超时毫秒，默认 30000，上限 300000 |
| `maxRows` | number | 否 | 最大返回行数，默认 500，上限 10000 |
| `transaction` | boolean | 否 | 是否在单事务中执行；数组 SQL 时响应额外返回 `transaction` 标记 |

`sql` 为字符串时只能包含一条语句，末尾分号允许。包含多条语句会返回 `QUERY_ERROR` 且不会执行，需要多条语句时改用字符串数组逐条提交。
`sql` 为字符串时，响应 `data` 直接为 `QueryResult`；为数组时，响应 `data` 为 `{ results: QueryResult[], transaction: boolean, duration: number }`。

请求体按 `dbType` 严格校验：未知字段（如 `params`）返回 `VALIDATION_ERROR`，不会静默忽略。当前不支持参数占位符（`$1` / `?`），值需安全拼接到 SQL 文本中。

### NDJSON 流式

请求头 `Accept: application/x-ndjson` 时，响应以逐行 JSON 输出。首行为元信息 `{ "type": "meta", "columns": [...], "rowCount": 100, "command": "SELECT", "totalFetched": 100, "truncated": false, "duration": 3 }`，其后每行为 `{ "type": "row", "data": { ... } }`。

该模式忽略请求中的 `maxRows`，改用固定上限 10000 行；超过上限时 `meta.truncated=true`、`meta.totalFetched` 为实际查询到的总行数。执行失败时返回普通 JSON 错误响应（`Content-Type: application/json`），客户端需同时兼容两种响应格式。

`sql` 为数组时，每条语句依次输出一组 meta 与数据行，客户端按 `type=meta` 分段。

### 结果字段语义

`rowCount` 与 `totalFetched` 是查询到的总行数，`rows` 是应用 `maxRows` 截断后的数据。`truncated=true` 时以 `rowCount` 判断完整规模，不能把 `rows.length` 当作总行数。

### dataType 规范化

`columns[].dataType` 返回可读类型名：PostgreSQL 返回 `integer`、`varchar` 等，MySQL 返回 `int`、`varchar` 等，Oracle 保留大写 `VARCHAR2`、`NUMBER`，SQLite 返回声明类型。映射表未收录的类型返回原始 OID 数字字符串。

### 值序列化

响应中的 `rows` 使用稳定的 JSON 表示，重点关注：

| 数据库类型 | JSON 表示 |
|---|---|
| `bigint`、`numeric` | 字符串，避免精度丢失，如 `"9007199254740993"` |
| `float8` 的 `NaN` / `Infinity` | 字符串 `"NaN"`、`"Infinity"`、`"-Infinity"`，不会变成 `null` |
| `date`（PostgreSQL） | 原文 `"YYYY-MM-DD"` |
| `timestamp`（不带时区） | 原文 `"YYYY-MM-DD HH:MM:SS"` |
| `timestamptz` | ISO 8601 字符串，如 `"2024-01-01T19:04:05.000Z"` |
| `bytea` / BLOB | `{ "type": "Buffer", "encoding": "base64", "data": "3q2+7w==" }` |
| `json` / `jsonb` | 已解析的 JSON 对象 |
| 数组类型 | JSON 数组 |
| `interval` | 对象，如 `{ "days": 1, "hours": 2, "minutes": 3, "seconds": 4 }` |

结果中存在同名列时，`columns` 保留全部列定义，`rows` 中同名字段后者覆盖前者，查询时应使用别名区分。

## 连接测试

```http
POST /api/ping
```

```json
{
  "dbType": "postgres",
  "connection": { ... },
  "timeout": 30000
}
```

返回 `{ ok: true, duration: 12, serverVersion: "PostgreSQL 16.1" }`。

## Redis

```http
POST /api/redis/command
```

```json
{
  "connection": { "host": "127.0.0.1", "port": 6379, "password": "...", "db": 0, "tls": false, "username": "default" },
  "command": "GET",
  "args": ["key1"],
  "timeout": 5000
}
```

返回 `{ type: "string", result: "value", duration: 3 }`。type 值：`string`、`integer`、`array`、`null`、`status`。

## MongoDB

```http
POST /api/mongodb/command
```

```json
{
  "connection": { "url": "mongodb://127.0.0.1:27017", "database": "test", "username": "...", "password": "...", "authSource": "admin" },
  "command": { "find": "users", "filter": {} },
  "timeout": 30000
}
```

## Neo4j

```http
POST /api/neo4j/cypher
```

```json
{
  "connection": { "url": "bolt://127.0.0.1:7687", "username": "neo4j", "password": "..." },
  "cypher": "MATCH (n) RETURN n LIMIT 10",
  "params": {},
  "timeout": 30000
}
```

返回 `{ columns, rows, rowCount, duration, counters? }`。Neo4j 特殊类型（Integer、Node、Relationship、Path）自动序列化为普通 JSON。

## Elasticsearch

```http
POST /api/elasticsearch/request
```

```json
{
  "connection": { "url": "http://127.0.0.1:9200", "username": "...", "password": "...", "apiKey": "..." },
  "method": "GET",
  "path": "/_cluster/health",
  "body": null,
  "timeout": 30000
}
```

纯 HTTP 代理，不依赖 ES SDK。method 支持 GET/POST/PUT/DELETE/HEAD。body 为字符串时按 NDJSON 透传（用于 _bulk 等接口）。

## HBase

```http
POST /api/hbase/action
```

```json
{
  "connection": { "restUrl": "http://127.0.0.1:8080", "namespace": "default" },
  "action": "scan",
  "params": { "table": "user_info", "limit": 100 },
  "timeout": 30000
}
```

### action 列表

| action | params | 说明 |
|---|---|---|
| `clusterStatus` | - | 集群状态 |
| `listTables` | - | 表列表 |
| `listNamespaces` | - | 命名空间列表 |
| `tableSchema` | `{ table }` | 表结构 |
| `createTable` | `{ table, columnFamilies: [{ name, maxVersions? }] }` | 创建表 |
| `deleteTable` | `{ table }` | 删除表 |
| `enableTable` | - | 不支持，返回 QUERY_ERROR |
| `disableTable` | - | 不支持，返回 QUERY_ERROR |
| `get` | `{ table, rowKey, columns? }` | 单行读取 |
| `scan` | `{ table, startRow?, stopRow?, columns?, limit? }` | 范围扫描 |
| `put` | `{ table, rowKey, cells: [{ column, value }] }` | 写入 |
| `delete` | `{ table, rowKey, columns? }` | 删除 |

`enableTable` 与 `disableTable` 因 HBase REST Gateway 不提供对应能力，明确返回错误并说明需通过 HBase Shell 或 Thrift 执行。

连接参数中的 `namespace` 指定后，所有表级操作按 `namespace:table` 拼接 REST 路径。

## Milvus

```http
POST /api/milvus/action
```

```json
{
  "connection": { "address": "127.0.0.1:19530", "database": "default", "token": "..." },
  "action": "search",
  "params": { "collection": "articles", "vector": [0.1, 0.2, ...], "topK": 10 },
  "timeout": 30000
}
```

### action 列表

集合管理：`listDatabases`、`listCollections`、`describeCollection`、`createCollection`、`dropCollection`、`getCollectionStats`

索引管理：`createIndex`、`describeIndex`、`dropIndex`

数据操作：`insert`、`delete`、`query`

向量搜索：`search`、`hybridSearch`

## 消息队列

### 管理操作

```http
POST /api/mq/{mqType}/admin
```

mqType：`kafka`、`rabbitmq`、`rocketmq`

通用 action：`clusterInfo`、`listTopics`、`topicDetail`、`createTopic`、`deleteTopic`、`listConsumerGroups`、`consumerProgress`、`resetOffset`

Kafka 独有：`topicPartitions`

RabbitMQ 独有：`listExchanges`、`listBindings`、`createExchange`、`deleteExchange`、`createBinding`

RocketMQ 独有：`topicRoute`、`topicStats`

### 消息操作

```http
POST /api/mq/{mqType}/message
```

Kafka：`send`、`queryByOffset`、`queryByTime`、`peek`

RabbitMQ：`send`、`peek`（不支持 queryByOffset/queryByTime/queryById/queryByKey，返回明确错误说明原因）

RocketMQ：`send`、`queryByOffset`、`queryByTime`、`queryById`、`queryByKey`、`peek`

### 连接参数

Kafka：`{ brokers: "host:port,host:port", sasl?: { mechanism, username, password }, ssl?: boolean }`

RabbitMQ：`{ url: "http://host:15672", username, password, vhost? }`

RocketMQ：`{ namesrvAddr: "host:port;host:port", accessKey?, secretKey? }`

### RocketMQ 实现说明

RocketMQ 驱动通过纯 TypeScript 实现 remoting 协议直连 NameServer 与 Broker，不依赖原生编译的 SDK。管理操作先向 NameServer 获取集群信息或 Topic 路由，再向 Broker master 发送具体请求。消息体按 CommitLog 存储格式解码，输出统一的 `{ topic, partition, offset, key, value, timestamp, headers, tag, msgId }` 结构。

连接参数同时提供 `accessKey` 与 `secretKey` 时启用 ACL v1 签名：每个请求按排序后的 extFields 值与 body 计算 HMAC-SHA1，Base64 后写入 `Signature` 字段。

## 兼容路由

```http
POST /api/{dbType}/sql
```

仅兼容旧客户端，新代码必须使用 `POST /api/sql/{dbType}`。过渡期结束后删除。

## 安全边界

- 认证：所有业务请求必须携带有效 Bearer Token；认证失败记录 `[AUTH] DENIED <ip> <method> <path> reason=<...>`，不记录 Token
- 失败限流：同一来源 1 小时内失败 5 次后进入限流，返回 `429` 并带 `Retry-After`；限流期间不再逐条打印拒绝日志
- 启动检查：未设置 `DBX_TOKEN` 时直接拒绝启动；首尾空白自动去除；长度不足 8 位或内部含空白字符时打印 `[AUTH]` 告警，不阻断启动
- 公网隧道：只由 `DBX_TUNNEL` 控制，与 Token 是否自定义无关
- 来源 IP：默认取 socket 地址；隧道模式下仅当直连对端是回环地址（cloudflared）、或显式设置 `DBX_TRUST_PROXY=1` 时，才读取 `cf-connecting-ip` / `x-forwarded-for` / `x-real-ip`，避免客户端伪造审计日志和绕过限流
- CORS：当前全开（`Access-Control-Allow-Origin: *`），鉴权完全依赖 Bearer Token
- 参数校验：zod 按数据源类型严格校验连接参数与操作参数
- 连接超时：默认 5 秒
- 查询超时：默认 30 秒，可通过 `timeout` 调整，上限 5 分钟
- 结果限制：默认 500 行，可通过 `maxRows` 调整，上限 10000
- 日志脱敏：不记录密码与 Token；启动信息中的自定义 Token 只显示首尾。SQL 默认只记录语句类型与长度，设置 `DBX_LOG_SQL=1` 后输出原文
- 连接阶段错误（认证失败、库不存在、SSL 不匹配、连接数耗尽、连接超时）统一返回 `CONNECTION_ERROR`，客户端应核对地址、端口与凭据
- 无状态：每次请求自带连接信息，不保存会话和历史

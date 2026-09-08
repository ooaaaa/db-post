# DBX 接口设计概览

## 接口总览

所有接口均为 `POST` 方法，请求体 JSON，响应统一 `{ ok, data/error }` 结构。鉴权方式见 [鉴权方案](./鉴权方案.md)。

| 分类 | 路径 | 覆盖中间件 | 文档 |
|---|---|---|---|
| 关系型数据库 | `POST /api/sql/{dbType}` | PostgreSQL, MySQL, SQLite, SQL Server, Oracle | [关系型数据库API](./关系型数据库API.md) |
| Redis | `POST /api/redis/command` | Redis, Valkey, Dragonfly, KeyDB | [Redis-API](./Redis-API.md) |
| MongoDB | `POST /api/mongodb/command` | MongoDB, DocumentDB | [MongoDB-API](./MongoDB-API.md) |
| Neo4j | `POST /api/neo4j/cypher` | Neo4j, Memgraph | [Neo4j-API](./Neo4j-API.md) |
| Elasticsearch | `POST /api/elasticsearch/request` | Elasticsearch, OpenSearch | [Elasticsearch-API](./Elasticsearch-API.md) |
| HBase | `POST /api/hbase/action` | HBase | [HBase-API](./HBase-API.md) |
| Milvus | `POST /api/milvus/action` | Milvus, Zilliz Cloud | [Milvus-API](./Milvus-API.md) |
| 消息队列 | `POST /api/mq/{mqType}/admin`<br>`POST /api/mq/{mqType}/message` | Kafka, RabbitMQ, RocketMQ | [消息队列API](./消息队列API.md) |

向量搜索：pgvector 走 `/api/sql/postgres`，sqlite-vec 走 `/api/sql/sqlite`，不单独开接口。

## 统一响应格式

### 成功

```json
{
  "ok": true,
  "data": { ... }
}
```

### 失败

```json
{
  "ok": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "可读的错误描述",
    "duration": 12,
    "details": [],
    "detail": {}
  }
}
```

`error` 中 `code` 和 `message` 固定存在，`duration`、`details`、`detail` 按场景可选。

## 全局错误码

所有接口共用以下错误码，各文档不再单独定义：

| code | HTTP 状态码 | 含义 | 触发场景 |
|---|---|---|---|
| `VALIDATION_ERROR` | 400 | 请求参数校验失败 | 缺少必填字段、类型错误、值不合法 |
| `UNSUPPORTED_TYPE` | 400 | 不支持的类型标识 | dbType / mqType 不在支持列表中 |
| `CONNECTION_ERROR` | 400 | 连接目标系统失败 | 网络不通、认证拒绝、DNS 解析失败 |
| `QUERY_ERROR` | 400 | 操作执行错误 | SQL 语法错误、命令失败、索引不存在等 |
| `QUERY_TIMEOUT` | 408 | 操作超时 | 超过请求指定或默认的超时时间 |
| `UNAUTHORIZED` | 401 | DBX Token 无效或缺失 | 未携带 Token、Token 不匹配 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 | 未预期的异常 |

各中间件 API 文档中的错误码表引用此全局定义，不再各自罗列。

## 设计原则

1. **无状态**：每次请求自带完整连接信息，服务端不保存连接、会话、历史
2. **协议透传**：尽量利用目标系统的原生协议作为通用接口（SQL、Redis 命令、Cypher、MongoDB Command、ES REST），而非为每种操作场景拆分接口
3. **统一错误边界**：无论目标系统返回什么格式的错误，Service 统一翻译为 `ok: false` + 全局错误码，调用方只需检查外层 `ok` 字段
4. **path 参数区分类型**：同族中间件（关系型、消息队列）通过 URL 路径参数区分具体类型，便于网关路由和日志审计
5. **鉴权与业务隔离**：鉴权由中间件统一拦截，路由层不感知

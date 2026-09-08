# Milvus API

## 要求

- **无状态**：每次请求自带连接信息，服务端不维护连接和会话
- **通用性**：一个接口覆盖所有 Milvus 操作，通过 action 枚举收敛
- **统一响应格式**：与关系型数据库 API 共用 `ok` / `error` 外层结构
- **Agent 友好**：错误码稳定、响应结构可预测

## 支持的类型

| dbType | 数据库 | 后端驱动 | 说明 |
|---|---|---|---|
| `milvus` | Milvus | `@zilliz/milvus2-sdk-node` | 含 Zilliz Cloud 托管版 |

pgvector（PostgreSQL）和 sqlite-vec（SQLite）的向量操作本质是 SQL，直接走 `POST /api/sql/postgres` 和 `POST /api/sql/sqlite`，不在此接口范围内。

## 设计思路

Milvus 的操作模型围绕 Collection（集合）展开：创建 Collection + Schema -> 插入向量 -> 创建索引 -> ANN 搜索。没有 SQL，也没有统一的命令协议，但操作场景收敛，用 action 化接口即可覆盖。

## 接口定义

### 执行操作

```
POST /api/milvus/action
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
    "address": "127.0.0.1:19530",
    "database": "default"
  },
  "action": "search",
  "params": {
    "collection": "articles",
    "vector": [0.1, 0.2, 0.3],
    "vectorField": "embedding",
    "topK": 10,
    "metricType": "COSINE",
    "filter": "category == \"tech\"",
    "outputFields": ["title", "content"]
  },
  "timeout": 30000
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | Milvus 连接参数 |
| `action` | `string` | 是 | 操作类型，见下方 action 列表 |
| `params` | `object` | 否 | action 对应的参数，默认 `{}` |
| `timeout` | `number` | 否 | 超时（毫秒），默认 30000，最大 300000 |

#### 连接参数

```json
{
  "address": "127.0.0.1:19530",
  "database": "default",
  "token": null,
  "username": null,
  "password": null
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `address` | `string` | 是 | gRPC 地址，格式 `host:port` |
| `database` | `string` | 否 | `default` |
| `token` | `string` | 否 | Zilliz Cloud 或启用认证时的 Token |
| `username` | `string` | 否 | 与 `password` 配对，替代 `token` |
| `password` | `string` | 否 | - |

#### action 列表

**集合管理**

| action | params | 说明 |
|---|---|---|
| `listDatabases` | - | 列出所有数据库 |
| `listCollections` | - | 列出当前数据库的所有 Collection |
| `describeCollection` | `{ "collection": "articles" }` | Collection 详情（Schema、索引、行数） |
| `createCollection` | `{ "collection": "articles", "fields": [...] }` | 创建 Collection，fields 定义 Schema |
| `dropCollection` | `{ "collection": "articles" }` | 删除 Collection |
| `getCollectionStats` | `{ "collection": "articles" }` | Collection 统计（行数、存储大小） |

**索引管理**

| action | params | 说明 |
|---|---|---|
| `createIndex` | `{ "collection": "articles", "field": "embedding", "indexType": "IVF_FLAT", "metricType": "COSINE", "params": { "nlist": 128 } }` | 创建向量索引 |
| `describeIndex` | `{ "collection": "articles", "field": "embedding" }` | 索引详情 |
| `dropIndex` | `{ "collection": "articles", "field": "embedding" }` | 删除索引 |

**数据操作**

| action | params | 说明 |
|---|---|---|
| `insert` | `{ "collection": "articles", "data": [{ "title": "...", "embedding": [...] }] }` | 插入数据 |
| `delete` | `{ "collection": "articles", "filter": "id in [1, 2, 3]" }` | 按条件删除 |
| `query` | `{ "collection": "articles", "filter": "category == \"tech\"", "outputFields": ["title"], "limit": 10 }` | 标量条件查询 |

**向量搜索**

| action | params | 说明 |
|---|---|---|
| `search` | `{ "collection": "articles", "vector": [...], "vectorField": "embedding", "topK": 10, "metricType": "COSINE", "filter": "...", "outputFields": [...] }` | ANN 向量搜索 |
| `hybridSearch` | `{ "collection": "articles", "searches": [{ "vector": [...], "vectorField": "embedding", "topK": 10 }], "rerank": { "strategy": "rrf" }, "outputFields": [...], "limit": 10 }` | 多向量混合搜索 + 重排序 |

**search params 详细说明**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `collection` | `string` | 是 | 目标 Collection |
| `vector` | `number[]` | 是 | 查询向量 |
| `vectorField` | `string` | 否 | 向量字段名，Collection 只有一个向量字段时可省略 |
| `topK` | `number` | 否 | 返回最近邻数量，默认 10，最大 16384 |
| `metricType` | `string` | 否 | 距离度量：`COSINE` / `L2` / `IP`，默认使用索引创建时的度量 |
| `filter` | `string` | 否 | 标量过滤表达式，Milvus 布尔表达式语法 |
| `outputFields` | `string[]` | 否 | 需要返回的标量字段，默认返回主键 |
| `searchParams` | `object` | 否 | 索引特定参数，如 `{ "nprobe": 16 }` |

#### 成功响应 (HTTP 200)

**search 结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "results": [
        { "id": 42, "distance": 0.95, "title": "向量数据库入门", "content": "..." },
        { "id": 17, "distance": 0.89, "title": "ANN 算法详解", "content": "..." }
      ],
      "count": 2
    },
    "duration": 25
  }
}
```

**query 结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "rows": [
        { "id": 42, "title": "向量数据库入门", "category": "tech" }
      ],
      "count": 1
    },
    "duration": 8
  }
}
```

**insert 结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "insertCount": 100,
      "ids": [1001, 1002, 1003]
    },
    "duration": 45
  }
}
```

**listCollections 结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "collections": [
        { "name": "articles", "rowCount": 50000 },
        { "name": "products", "rowCount": 12000 }
      ]
    },
    "duration": 5
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `data.result` | `object` | action 对应的返回数据，结构随 action 变化 |
| `data.duration` | `number` | 执行耗时，毫秒 |

#### 错误响应

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败 |
| `CONNECTION_ERROR` | 400 | 连接 Milvus 失败 |
| `QUERY_ERROR` | 400 | 操作执行错误（Collection 不存在、维度不匹配等） |
| `QUERY_TIMEOUT` | 408 | 操作超时 |
| `UNAUTHORIZED` | 401 | DBX Token 无效 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 |

## 使用示例

### 向量搜索

```bash
curl -X POST http://127.0.0.1:3901/api/milvus/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "address": "127.0.0.1:19530" },
    "action": "search",
    "params": {
      "collection": "articles",
      "vector": [0.1, 0.2, 0.3, 0.4],
      "topK": 5,
      "outputFields": ["title", "content"]
    }
  }'
```

### 插入数据

```bash
curl -X POST http://127.0.0.1:3901/api/milvus/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "address": "127.0.0.1:19530" },
    "action": "insert",
    "params": {
      "collection": "articles",
      "data": [
        { "title": "hello", "embedding": [0.1, 0.2, 0.3, 0.4] }
      ]
    }
  }'
```

### 列出 Collection

```bash
curl -X POST http://127.0.0.1:3901/api/milvus/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "address": "127.0.0.1:19530" },
    "action": "listCollections"
  }'
```

### 标量条件查询

```bash
curl -X POST http://127.0.0.1:3901/api/milvus/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "address": "127.0.0.1:19530" },
    "action": "query",
    "params": {
      "collection": "articles",
      "filter": "category == \"tech\" && views > 1000",
      "outputFields": ["title", "views"],
      "limit": 20
    }
  }'
```

### 测试连接

```bash
curl -X POST http://127.0.0.1:3901/api/milvus/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "address": "127.0.0.1:19530" },
    "action": "listDatabases"
  }'
```

## 安全边界

| 边界 | 行为 |
|---|---|
| 认证 | Bearer Token 校验 |
| 参数校验 | zod 校验连接参数、action 白名单、params 按 action 校验 |
| 连接超时 | 默认 5 秒 |
| 操作超时 | 默认 30 秒，上限 5 分钟 |
| 向量维度 | 不校验，由 Milvus 服务端校验并返回错误 |
| 危险操作 | 不拦截 dropCollection / delete，由客户端策略控制 |
| 日志脱敏 | 不记录 Token / 密码；向量数据不记录（维度可能很大） |

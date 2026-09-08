# Elasticsearch API

## 要求

- **无状态**：每次请求自带连接信息，服务端不缓存集群状态
- **通用性**：一个接口覆盖所有 ES 操作，直接代理 REST API，不按操作类型拆分
- **统一响应格式**：与关系型数据库 API 共用 `ok` / `error` 外层结构
- **Agent 友好**：错误码稳定、响应结构可预测

## 支持的类型

| dbType | 数据库 | 后端驱动 | 说明 |
|---|---|---|---|
| `elasticsearch` | Elasticsearch / OpenSearch | HTTP 代理 | 无需专用 SDK，直接转发 REST 请求 |

## 设计思路

Elasticsearch 本身就是 REST API，它的 **HTTP 方法 + 路径 + 请求体** 就是通用接口。所有操作（搜索、索引管理、Mapping、聚合、集群状态）都可以通过原始 REST 调用完成。

Service 的职责：接收 ES REST 请求描述 + 连接信息 -> 代理转发到 ES 集群 -> 原样返回结果。本质是一个带鉴权的 HTTP 代理。

这比封装 `@elastic/elasticsearch` SDK 更通用：不受 SDK 版本与 ES 版本的兼容矩阵约束，任何 ES 版本的任何 API 都能直接调用。

## 接口定义

### 执行请求

```
POST /api/elasticsearch/request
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
    "url": "http://127.0.0.1:9200",
    "username": "elastic",
    "password": "changeme"
  },
  "method": "POST",
  "path": "/my-index/_search",
  "body": {
    "query": { "match": { "title": "hello" } },
    "size": 10
  },
  "timeout": 30000
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | ES 连接参数 |
| `method` | `string` | 是 | HTTP 方法：`GET` / `POST` / `PUT` / `DELETE` / `HEAD` |
| `path` | `string` | 是 | ES REST 路径，如 `/_cat/indices`、`/my-index/_search` |
| `body` | `object \| null` | 否 | 请求体，GET/DELETE 时通常不需要 |
| `timeout` | `number` | 否 | 请求超时（毫秒），默认 30000，最大 300000 |

#### 连接参数

```json
{
  "url": "http://127.0.0.1:9200",
  "username": "elastic",
  "password": "changeme",
  "apiKey": null
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `url` | `string` | 是 | ES 集群地址，含协议和端口 |
| `username` | `string` | 否 | - |
| `password` | `string` | 否 | 与 `username` 配对使用 |
| `apiKey` | `string` | 否 | ES API Key，与 username/password 二选一 |

#### 成功响应 (HTTP 200)

ES 原始响应直接放在 `data.result` 中，不做结构转换。

```json
{
  "ok": true,
  "data": {
    "statusCode": 200,
    "result": {
      "took": 5,
      "timed_out": false,
      "hits": {
        "total": { "value": 42, "relation": "eq" },
        "hits": [
          { "_index": "my-index", "_id": "1", "_source": { "title": "hello world" } }
        ]
      }
    },
    "duration": 23
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `data.statusCode` | `number` | ES 集群返回的 HTTP 状态码 |
| `data.result` | `object \| string` | ES 原始响应体，保持原始结构不做转换 |
| `data.duration` | `number` | 从 Service 到 ES 的往返耗时，毫秒 |

ES 返回 4xx/5xx 时，Service 将其翻译为 `ok: false` + `QUERY_ERROR`，与其他中间件的错误处理策略一致。调用方只需检查外层 `ok` 字段即可判断成败，无需按中间件类型分别处理。

ES 原始错误信息放在 `error.detail` 中，`error.statusCode` 保留 ES 返回的 HTTP 状态码：

```json
{
  "ok": false,
  "error": {
    "code": "QUERY_ERROR",
    "message": "index_not_found_exception: no such index [missing]",
    "statusCode": 404,
    "detail": {
      "root_cause": [{ "type": "index_not_found_exception", "reason": "no such index [missing]" }],
      "type": "index_not_found_exception",
      "reason": "no such index [missing]"
    },
    "duration": 3
  }
}
```

#### 错误响应

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败（缺少 method、path 等） |
| `CONNECTION_ERROR` | 400 | 无法连接 ES 集群（网络不通、DNS 解析失败） |
| `QUERY_ERROR` | 400 | ES 返回 4xx/5xx 错误（索引不存在、查询语法错误等） |
| `QUERY_TIMEOUT` | 408 | 请求 ES 超时 |
| `UNAUTHORIZED` | 401 | DBX Token 无效 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 |

## 使用示例

### 搜索文档

```bash
curl -X POST http://127.0.0.1:3901/api/elasticsearch/request \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "http://127.0.0.1:9200" },
    "method": "POST",
    "path": "/my-index/_search",
    "body": { "query": { "match_all": {} }, "size": 5 }
  }'
```

### 查看索引列表

```bash
curl -X POST http://127.0.0.1:3901/api/elasticsearch/request \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "http://127.0.0.1:9200" },
    "method": "GET",
    "path": "/_cat/indices?format=json&v=true"
  }'
```

### 查看 Mapping

```bash
curl -X POST http://127.0.0.1:3901/api/elasticsearch/request \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "http://127.0.0.1:9200" },
    "method": "GET",
    "path": "/my-index/_mapping"
  }'
```

### 创建索引

```bash
curl -X POST http://127.0.0.1:3901/api/elasticsearch/request \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "http://127.0.0.1:9200" },
    "method": "PUT",
    "path": "/new-index",
    "body": {
      "settings": { "number_of_shards": 1, "number_of_replicas": 0 },
      "mappings": { "properties": { "title": { "type": "text" }, "created_at": { "type": "date" } } }
    }
  }'
```

### 集群健康检查

```bash
curl -X POST http://127.0.0.1:3901/api/elasticsearch/request \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "http://127.0.0.1:9200" },
    "method": "GET",
    "path": "/_cluster/health"
  }'
```

## 安全边界

| 边界 | 行为 |
|---|---|
| 认证 | Bearer Token 校验 |
| 参数校验 | zod 校验连接参数、method 白名单、path 非空 |
| 请求超时 | 默认 30 秒，上限 5 分钟 |
| 路径限制 | 不限制，所有 ES REST API 路径均可访问 |
| 日志脱敏 | 不记录密码和 API Key；请求体日志可配置截断 |

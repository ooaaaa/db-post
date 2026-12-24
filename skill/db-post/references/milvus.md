# Milvus

端点：`POST $DB_POST_URL/api/milvus/action`

通过 Milvus Node SDK 连接，适用于 Milvus 与 Zilliz Cloud。

## 连接参数

| 字段 | 必填 | 说明 |
|---|---|---|
| `address` | 是 | `host:port`，如 `127.0.0.1:19530` |
| `database` | 否 | 默认 `default` |
| `token` | 否 | Zilliz Cloud 或开启鉴权的实例使用 |
| `username` + `password` | 否 | 提供 `username` 时 `password` 必填 |

`token` 与 `username`/`password` 二选一。

## 请求

```bash
curl -fsS -X POST "$DB_POST_URL/api/milvus/action" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"address":"127.0.0.1:19530","database":"default"},
    "action":"search",
    "params":{"collection":"articles","vector":[0.1,0.2,0.3],"topK":10,"outputFields":["title"]},
    "timeout":30000
  }'
```

| 字段 | 说明 |
|---|---|
| `action` | 必填，见下表 |
| `params` | 随 action 变化 |
| `timeout` | `1000～300000` 毫秒，默认 `30000` |

## action 列表

| action | params |
|---|---|
| `listDatabases` | 无 |
| `listCollections` | 无 |
| `describeCollection` | `{collection}` |
| `createCollection` | `{collection, fields:[{...}]}` |
| `dropCollection` | `{collection}` |
| `getCollectionStats` | `{collection}` |
| `createIndex` | `{collection, field, indexType?, metricType?, params?}` |
| `describeIndex` | `{collection, field}` |
| `dropIndex` | `{collection, field}` |
| `insert` | `{collection, data:[{...}]}` |
| `delete` | `{collection, filter}` |
| `query` | `{collection, filter, outputFields?, limit?}` |
| `search` | `{collection, vector, vectorField?, topK?, metricType?, filter?, outputFields?, searchParams?}` |
| `hybridSearch` | `{collection, searches:[{vector, vectorField, topK?, params?}], rerank?, outputFields?, limit?}` |

取值范围：

- `topK`、`limit`：`1～16384`
- `metricType`：`COSINE`、`L2`、`IP`
- `createIndex` 的 `indexType` 默认 `IVF_FLAT`，`metricType` 默认 `COSINE`

`query` 和 `delete` 的 `filter` 必填，例如 `age >= 18` 或 `id in [1,2,3]`。

## 响应

`data`：`{"result":{...},"duration":8}`，`result` 为 SDK 原始返回，通常带 `status` 与 `data` 字段。

## 注意

- `hybridSearch` 需要 Milvus 2.4 及以上
- 向量维度必须与 collection 定义一致，否则插入或检索失败
- 写操作按 SKILL.md「写操作流程」生成审计文件并等用户确认；`dropCollection`、`dropIndex`、批量 `delete` 还需说明影响实体数
- 查询和检索必须给出合理的 `limit` / `topK`，避免全量拉取
- 不在日志或回复中输出 token 或密码

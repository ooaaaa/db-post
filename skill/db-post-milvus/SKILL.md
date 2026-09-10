---
name: db-post-milvus
description: 通过 db-post HTTP 网关管理和查询 Milvus
---

# db-post Milvus

## 使用前

首次调用时主动询问网关地址、访问 Token 和 Milvus 连接信息。已在当前会话提供的信息直接复用，不重复询问，不要求用户配置环境变量。将询问结果作为当前操作的临时 `DB_POST_URL` 和 `DBX_TOKEN` 使用，不写入文件或日志。

使用 `POST $DB_POST_URL/api/milvus/action`。

```bash
curl -fsS -X POST "$DB_POST_URL/api/milvus/action" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"address":"127.0.0.1:19530","database":"default","token":"secret"},
    "action":"query",
    "params":{"collection":"users","filter":"age >= 18","outputFields":["id","name"],"limit":10},
    "timeout":30000
  }'
```

连接参数：`address` 必填；`database`、`token`、`username`、`password` 可选。`timeout` 范围为 1000～300000 毫秒，默认 30000。

支持的 action：

- 数据库与集合：`listDatabases`、`listCollections`、`describeCollection`、`createCollection`、`dropCollection`、`getCollectionStats`
- 索引：`createIndex`、`describeIndex`、`dropIndex`
- 数据：`insert`、`delete`、`query`、`search`、`hybridSearch`

集合参数统一使用 `collection`；查询设置 `limit`；向量搜索使用 `vector` 和 `topK`。成功时读取 `data.result`、`data.duration`。删除集合、索引或批量数据前必须明确影响范围。
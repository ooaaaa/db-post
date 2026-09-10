---
name: db-post-elasticsearch
description: 通过 db-post HTTP 网关调用 Elasticsearch REST API
---

# db-post Elasticsearch

## 使用前

首次调用时主动询问网关地址、访问 Token 和 Elasticsearch 连接信息。已在当前会话提供的信息直接复用，不重复询问，不要求用户配置环境变量。将询问结果作为当前操作的临时 `DB_POST_URL` 和 `DBX_TOKEN` 使用，不写入文件或日志。

外层固定使用 `POST $DB_POST_URL/api/elasticsearch/request`，`method` 表示发往 Elasticsearch 的方法。

```bash
curl -fsS -X POST "$DB_POST_URL/api/elasticsearch/request" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"url":"http://127.0.0.1:9200","username":"elastic","password":"secret"},
    "method":"POST",
    "path":"/users/_search",
    "body":{"size":10,"query":{"match_all":{}}},
    "timeout":30000
  }'
```

连接参数：`url` 必填；可使用 `username` + `password`，或 `apiKey`。允许的 `method` 为 `GET`、`POST`、`PUT`、`DELETE`、`HEAD`。`timeout` 范围为 1000～300000 毫秒，默认 30000。

成功时读取 `data.statusCode`、`data.result`、`data.duration`。

- 搜索设置合理的 `size`，深分页优先使用 `search_after`
- `GET` 和 `HEAD` 请求不会转发 `body`
- 删除索引、`_delete_by_query` 或修改映射前必须明确影响范围
- 不在日志中输出 Token、API Key 或密码
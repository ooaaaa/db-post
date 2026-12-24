# Elasticsearch

端点：`POST $DB_POST_URL/api/elasticsearch/request`

纯 HTTP 透传，不依赖 ES SDK，可用于 Elasticsearch 7/8 与 OpenSearch。

## 连接参数

| 字段 | 必填 | 说明 |
|---|---|---|
| `url` | 是 | `http://` 或 `https://` 开头，如 `http://127.0.0.1:9200` |
| `username` + `password` | 否 | Basic 认证，提供 `username` 时 `password` 必填 |
| `apiKey` | 否 | API Key 认证，与 Basic 同时提供时 `apiKey` 优先 |

## 请求

```bash
curl -fsS -X POST "$DB_POST_URL/api/elasticsearch/request" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"url":"http://127.0.0.1:9200","username":"elastic","password":"secret"},
    "method":"POST",
    "path":"/users/_search",
    "body":{"query":{"match":{"name":"alice"}},"size":10},
    "timeout":30000
  }'
```

| 字段 | 说明 |
|---|---|
| `method` | `GET`、`POST`、`PUT`、`DELETE`、`HEAD`，大小写不敏感 |
| `path` | 必填，ES 路径，如 `/_cluster/health`、`/users/_search` |
| `body` | 可选，对象、数组、字符串或 `null`；字符串按 NDJSON 原样透传（用于 `_bulk`） |
| `timeout` | `1000～300000` 毫秒，默认 `30000` |

`GET` 和 `HEAD` 不发送 body。`_bulk` 示例：

```json
{
  "connection": {"url": "http://127.0.0.1:9200"},
  "method": "POST",
  "path": "/users/_bulk",
  "body": "{\"index\":{\"_id\":\"1\"}}\n{\"name\":\"alice\"}\n"
}
```

## 响应

`data`：`{"statusCode":200,"result":{...},"duration":8}`

- 响应 `Content-Type` 为 JSON 时 `result` 是对象，否则是文本
- ES 返回 4xx/5xx 时，接口返回 `QUERY_ERROR`，`error.statusCode` 保留原始状态码，`error.detail` 带 ES 原始错误体

## 注意

- 路径和 DSL 由调用方负责，网关不做语法校验
- 读写按路径语义判断，不按 HTTP 方法：`_search`、`_count`、`_msearch`、`_cat/*` 是查询，即使发 POST 也不算写；`_reindex`、`_update_by_query`、`_delete_by_query`、mapping / settings 变更即使发 POST 也算写
- 写请求按 SKILL.md「写操作流程」生成审计文件并等用户确认；删除索引、`_delete_by_query`、更新 mapping 还需说明影响文档数
- ES 8 默认开启安全认证，ES 7 的 type 概念在 8 中已移除，跨版本请求由调用方自行适配
- 不在日志或回复中输出密码和 API Key

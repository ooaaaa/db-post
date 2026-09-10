---
name: db-post-hbase
description: 通过 db-post HTTP 网关调用 HBase REST Gateway
---

# db-post HBase

## 使用前

首次调用时主动询问网关地址、访问 Token 和 HBase REST 连接信息。已在当前会话提供的信息直接复用，不重复询问，不要求用户配置环境变量。将询问结果作为当前操作的临时 `DB_POST_URL` 和 `DBX_TOKEN` 使用，不写入文件或日志。

使用 `POST $DB_POST_URL/api/hbase/action`。

```bash
curl -fsS -X POST "$DB_POST_URL/api/hbase/action" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"restUrl":"http://127.0.0.1:8080"},
    "action":"scan",
    "params":{"table":"users","limit":10},
    "timeout":30000
  }'
```

连接参数：`restUrl` 必填。`timeout` 范围为 1000～300000 毫秒，默认 30000。

支持的 action：

- 集群：`clusterStatus`、`listTables`、`listNamespaces`
- 表：`tableSchema`、`createTable`、`deleteTable`、`enableTable`、`disableTable`
- 数据：`get`、`scan`、`put`、`delete`

常用参数：表操作使用 `table`；单行操作使用 `rowKey`；`put` 使用 `cells:[{"column":"cf:name","value":"value"}]`；`scan` 可使用 `startRow`、`stopRow`、`limit`。

成功时读取 `data.result`、`data.duration`。注意 `enableTable`/`disableTable` 当前仅返回需通过 HBase Shell 或 Thrift 执行的提示。删除表或批量数据前必须明确影响范围。
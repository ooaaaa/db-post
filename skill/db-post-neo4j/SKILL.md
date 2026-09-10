---
name: db-post-neo4j
description: 通过 db-post HTTP 网关执行 Neo4j Cypher
---

# db-post Neo4j

## 使用前

首次调用时主动询问网关地址、访问 Token 和 Neo4j 连接信息。已在当前会话提供的信息直接复用，不重复询问，不要求用户配置环境变量。将询问结果作为当前操作的临时 `DB_POST_URL` 和 `DBX_TOKEN` 使用，不写入文件或日志。

使用 `POST $DB_POST_URL/api/neo4j/cypher`。

```bash
curl -fsS -X POST "$DB_POST_URL/api/neo4j/cypher" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"url":"bolt://127.0.0.1:7687","username":"neo4j","password":"secret","database":"neo4j"},
    "cypher":"MATCH (n:User) WHERE n.active = $active RETURN n LIMIT 10",
    "params":{"active":true},
    "timeout":30000
  }'
```

连接参数：`url`、`username`、`password` 必填；`database` 可选，默认 `neo4j`。`timeout` 范围为 1000～300000 毫秒，默认 30000。

成功时读取 `data.columns`、`data.rows`、`data.rowCount`、`data.duration`；写操作还可能返回 `data.counters`。

- 参数通过 `params` 传入，不拼接到 Cypher
- 查询必须设置合理的 `LIMIT`
- 执行 `DETACH DELETE` 或无条件删除前必须明确影响范围
- 不在日志中输出 Token 或数据库密码
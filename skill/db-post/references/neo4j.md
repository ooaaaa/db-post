# Neo4j

端点：`POST $DB_POST_URL/api/neo4j/cypher`

执行单条 Cypher 语句。写入模式运行，读写权限由数据库账号决定。

## 连接参数

| 字段 | 必填 | 说明 |
|---|---|---|
| `url` | 是 | 必须以 `neo4j://` 或 `bolt://` 开头，可带 `+s` / `+ssc` |
| `username` | 是 | 数据库用户名 |
| `password` | 是 | 数据库密码 |
| `database` | 否 | 默认 `neo4j` |

## 请求

```bash
curl -fsS -X POST "$DB_POST_URL/api/neo4j/cypher" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"url":"bolt://127.0.0.1:7687","username":"neo4j","password":"secret","database":"neo4j"},
    "cypher":"MATCH (n:User) WHERE n.active = $active RETURN n.name AS name LIMIT 10",
    "params":{"active":true},
    "timeout":30000
  }'
```

| 字段 | 说明 |
|---|---|
| `cypher` | 必填，单条 Cypher 语句 |
| `params` | 可选，参数对象 |
| `timeout` | `1000～300000` 毫秒，默认 `30000` |

## 响应

`data`：`{"columns":["name"],"rows":[{"name":"alice"}],"rowCount":1,"duration":5}`

写操作会额外返回 `counters`，例如 `{"nodesCreated":1,"propertiesSet":2}`。Neo4j 特殊类型（Integer、Node、Relationship、Path、Date 等）已序列化为普通 JSON。

## 注意

- 参数通过 `params` 传入，不要拼接进 Cypher 字符串
- 查询必须设置合理的 `LIMIT`，避免全图扫描
- 写语句（`CREATE`、`MERGE`、`SET`、`DELETE` 等）按 SKILL.md「写操作流程」生成审计文件并等用户确认；`DETACH DELETE`、批量 `SET` 还需说明影响节点数
- 一次只执行一条语句，不支持多语句批量
- 不在日志或回复中输出密码

---
name: db-post-sql
description: 通过 db-post HTTP 网关操作 PostgreSQL、MySQL、SQLite、SQL Server 和 Oracle
---

# db-post SQL

## 使用前

首次调用时主动询问网关地址、访问 Token、数据库类型和连接信息。已在当前会话提供的信息直接复用，不重复询问，不要求用户配置环境变量。将询问结果作为当前操作的临时 `DB_POST_URL` 和 `DBX_TOKEN` 使用，不写入文件或日志。

使用 `POST $DB_POST_URL/api/sql/{dbType}` 执行 SQL。`dbType` 为 `postgres`、`mysql`、`sqlite`、`mssql` 或 `oracle`。

## 请求

```bash
curl -fsS -X POST "$DB_POST_URL/api/sql/postgres" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"host":"127.0.0.1","port":5432,"database":"postgres","user":"postgres","password":"secret"},
    "sql":"SELECT * FROM users LIMIT 10",
    "timeout":30000,
    "maxRows":500
  }'
```

`timeout` 范围为 1000～300000 毫秒，默认 30000；`maxRows` 范围为 1～10000，默认 500。

## 连接参数

- PostgreSQL：`host`、`database`、`user`；可选 `port`、`password`、`ssl`
- MySQL：`host`、`database`、`user`；可选 `port`、`password`、`charset`、`ssl`
- SQL Server：`host`、`database`、`user`；可选 `port`、`password`、`encrypt`、`trustServerCertificate`、`instanceName`
- SQLite：`path`；可选 `mode=readonly|readwrite|memory`
- Oracle：`user`、`password`，并提供 `connectString`，或提供 `host`、`port` 与 `serviceName`/`sid`

## 处理规则

- 先调用 `GET $DB_POST_URL/api/health`，确认目标类型位于 `supportedTypes.sql`
- 成功时读取 `data.columns`、`data.rows`、`data.rowCount`、`data.duration`
- `data.truncated=true` 表示结果达到 `maxRows`，需要缩小查询范围或分页
- 执行写操作前明确作用范围；不要自动执行无 WHERE 的 UPDATE/DELETE 或 DROP/TRUNCATE
- 不在日志中输出 Token、密码或完整连接信息
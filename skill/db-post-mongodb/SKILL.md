---
name: db-post-mongodb
description: 通过 db-post HTTP 网关执行 MongoDB 原生命令
---

# db-post MongoDB

## 使用前

首次调用时主动询问网关地址、访问 Token 和 MongoDB 连接信息。已在当前会话提供的信息直接复用，不重复询问，不要求用户配置环境变量。将询问结果作为当前操作的临时 `DB_POST_URL` 和 `DBX_TOKEN` 使用，不写入文件或日志。

使用 `POST $DB_POST_URL/api/mongodb/command`，`command` 为 MongoDB 原生命令对象。

```bash
curl -fsS -X POST "$DB_POST_URL/api/mongodb/command" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"url":"mongodb://127.0.0.1:27017","database":"app","username":"user","password":"secret","authSource":"admin"},
    "command":{"find":"users","filter":{"active":true},"limit":10},
    "timeout":30000
  }'
```

连接参数：`url`、`database` 必填；`username`、`password`、`authSource` 可选。`timeout` 范围为 1000～300000 毫秒，默认 30000。

成功时读取 `data.result` 和 `data.duration`。

- 连通性使用 `{"ping":1}`
- 查询必须设置合理的 `limit`
- 写操作使用 MongoDB 原生命令语义
- 执行 `dropDatabase`、`drop` 或无条件批量删除前必须明确影响范围
- 不在日志中输出 Token、密码或完整连接 URI
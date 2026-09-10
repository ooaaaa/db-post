---
name: db-post-redis
description: 通过 db-post HTTP 网关执行 Redis 命令
---

# db-post Redis

## 使用前

首次调用时主动询问网关地址、访问 Token 和 Redis 连接信息。已在当前会话提供的信息直接复用，不重复询问，不要求用户配置环境变量。将询问结果作为当前操作的临时 `DB_POST_URL` 和 `DBX_TOKEN` 使用，不写入文件或日志。

使用 `POST $DB_POST_URL/api/redis/command`。

```bash
curl -fsS -X POST "$DB_POST_URL/api/redis/command" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"host":"127.0.0.1","port":6379,"db":0,"password":"secret"},
    "command":"GET",
    "args":["user:1"],
    "timeout":5000
  }'
```

连接参数：`host` 必填；`port`、`password`、`db`、`tls`、`username` 可选。`timeout` 范围为 500～30000 毫秒，默认 5000。

成功时读取 `data.type`、`data.result`、`data.duration`。命令及参数直接转发到 Redis：

- 连通性：`{"command":"PING"}`
- 读取：`{"command":"GET","args":["key"]}`
- 扫描优先使用 `SCAN`，不要在生产环境使用 `KEYS *`
- 执行 `FLUSHALL`、`FLUSHDB`、批量 `DEL` 前必须明确影响范围
- 不在日志中输出 Token、密码和敏感值
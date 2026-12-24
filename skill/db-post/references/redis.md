# Redis

端点：`POST $DB_POST_URL/api/redis/command`

适用于 Redis 以及兼容 RESP 协议的服务（Valkey、Dragonfly、KeyDB）。

## 连接参数

| 字段 | 必填 | 说明 |
|---|---|---|
| `host` | 是 | 主机名或 IP |
| `port` | 否 | 默认 `6379` |
| `password` | 否 | 无密码实例省略 |
| `db` | 否 | `0～15`，默认 `0` |
| `tls` | 否 | 是否启用 TLS |
| `username` | 否 | Redis 6 ACL 用户名，默认 `default` |

## 请求

```bash
curl -fsS -X POST "$DB_POST_URL/api/redis/command" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"host":"127.0.0.1","port":6379,"db":0,"password":"secret"},
    "command":"SCAN",
    "args":["0","MATCH","user:*","COUNT","100"],
    "timeout":5000
  }'
```

| 字段 | 说明 |
|---|---|
| `command` | 必填，命令名，大小写不敏感 |
| `args` | 可选，字符串或数字数组，按顺序作为命令参数 |
| `timeout` | `500～30000` 毫秒，默认 `5000` |

## 响应

`data`：`{"type":"string","result":"value","duration":3}`

`type` 取值：`string`、`integer`、`array`、`null`、`status`。

```bash
# 连通性
-d '{"connection":{"host":"127.0.0.1"},"command":"PING"}'

# 读取
-d '{"connection":{"host":"127.0.0.1"},"command":"GET","args":["user:1"]}'

# 查看 TTL
-d '{"connection":{"host":"127.0.0.1"},"command":"TTL","args":["user:1"]}'
```

## 注意

- 遍历键优先使用 `SCAN`，生产环境禁止 `KEYS *`
- 写命令按 SKILL.md「写操作流程」生成审计文件并等用户确认；`FLUSHALL`、`FLUSHDB`、批量 `DEL` 还需单独说明键数量
- `GETEX`、`SORT ... STORE`、`EVAL` / `EVALSHA`、`RESTORE`、`BGSAVE` 也属于写操作，不要因为命令名像读就按只读执行
- 命令原样转发，没有额外的命令白名单；危险命令的影响由调用方负责
- 不在日志或回复中输出密码和敏感值

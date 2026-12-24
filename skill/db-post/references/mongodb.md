# MongoDB

端点：`POST $DB_POST_URL/api/mongodb/command`

执行 MongoDB 原生命令，命令对象原样转发给 `db.command()`。

## 连接参数

| 字段 | 必填 | 说明 |
|---|---|---|
| `url` | 是 | 必须以 `mongodb://` 或 `mongodb+srv://` 开头 |
| `database` | 是 | 目标数据库名 |
| `username` | 否 | 需与 `password` 同时提供才生效 |
| `password` | 否 | 需与 `username` 同时提供才生效 |
| `authSource` | 否 | 默认 `admin` |

## 请求

```bash
curl -fsS -X POST "$DB_POST_URL/api/mongodb/command" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"url":"mongodb://127.0.0.1:27017","database":"app"},
    "command":{"find":"users","filter":{"active":true},"limit":10},
    "timeout":30000
  }'
```

| 字段 | 说明 |
|---|---|
| `command` | 必填，非空对象，即 MongoDB 原生命令 |
| `timeout` | `1000～300000` 毫秒，默认 `30000` |

常用命令：

```json
{"find":"users","filter":{"age":{"$gte":18}},"limit":10}
{"aggregate":"orders","pipeline":[{"$match":{"status":"paid"}},{"$limit":10}],"cursor":{}}
{"count":"users","query":{"active":true}}
{"distinct":"users","key":"city","query":{}}
{"listCollections":1}
{"collStats":"users"}
```

## 响应

`data`：`{"result":{...},"duration":3}`。`result` 为 MongoDB 的原始返回。

命令返回 `ok: 0` 时，接口返回 `QUERY_ERROR`，并在 `error.detail` 中带上原始结果。

## 注意

- 写命令（`insert`、`update`、`delete`、`drop`、`createIndex` 等）按 SKILL.md「写操作流程」生成审计文件并等用户确认
- 带 `$out` / `$merge` 的 `aggregate` 和带 `out` 的 `mapReduce` 会写数据，按写操作处理，不当作查询
- `command` 是原生命令 JSON，不是 mongo shell 语法，`db.xxx()` 写法不能执行
- 查询默认没有行数上限，必须自行加 `limit` 或聚合 `$limit`，避免一次拉回整集合
- 连接是每次请求新建、请求结束关闭，不保留会话状态
- 不在日志或回复中输出密码

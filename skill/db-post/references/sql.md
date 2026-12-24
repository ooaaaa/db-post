# 关系型数据库

端点：`POST $DB_POST_URL/api/sql/{dbType}`

`dbType`：`postgres`、`mysql`、`sqlite`、`mssql`、`oracle`

## 连接参数

| dbType | 必填 | 可选 |
|---|---|---|
| `postgres` | `host`、`port`、`database`、`user`、`password` | `ssl` |
| `mysql` | `host`、`port`、`database`、`user`、`password` | `charset`、`ssl` |
| `mssql` | `host`、`port`、`database`、`user`、`password` | `encrypt`、`trustServerCertificate`、`instanceName` |
| `sqlite` | `path`（`mode` 为 `memory` 时可省略） | `mode`：`readonly`、`readwrite`、`memory` |
| `oracle` | `user`、`password`，以及 `connectString`，或 `host` 与 `serviceName`/`sid` | `port`（默认 1521） |

说明：

- `password` 字段必须出现，可为空字符串
- TCP 数据源的 `port` 必填：postgres 5432、mysql 3306、mssql 1433、oracle 1521
- SQLite 的 `path` 是网关服务器上的本地路径，不是客户端路径；默认读写模式
- Oracle 优先使用 `connectString`；也可以给 `host` + `port` + `serviceName` 或 `sid`

## 执行 SQL

```bash
curl -fsS -X POST "$DB_POST_URL/api/sql/postgres" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"host":"127.0.0.1","port":5432,"database":"app","user":"app","password":"secret"},
    "sql":"SELECT id, name FROM users ORDER BY id LIMIT 10",
    "maxRows":500
  }'
```

请求体：

| 字段 | 说明 |
|---|---|
| `sql` | 字符串，或非空字符串数组 |
| `timeout` | `1000～300000` 毫秒，默认 `30000` |
| `maxRows` | `1～10000`，默认 `500` |
| `transaction` | 是否在单事务中执行，任一失败回滚；数组 SQL 时响应额外返回 `transaction` 标记。单条字符串同样包事务，但响应是单结果对象 |

`sql` 为字符串时只能包含一条语句（末尾分号允许）。包含多条语句会返回 `QUERY_ERROR` 且不会执行，需要多条语句时改用字符串数组逐条提交。请求体不接受未知字段，`params` 之类的字段会返回 `VALIDATION_ERROR`；当前不支持 `$1` / `?` 占位符，值需安全拼接到 SQL 文本中。

响应：

- `sql` 为字符串时，`data` 直接是结果对象
- `sql` 为数组时，`data` 为 `{"results":[...],"transaction":false,"duration":12}`

结果对象字段：`columns[].name`、`columns[].dataType`、`rows`、`rowCount`、`command`、`totalFetched`、`truncated`、`duration`、`message`。

`data.truncated=true` 表示结果超过 `maxRows`，只能看到前 `maxRows` 条，需要缩小查询范围或分页。`rowCount` 与 `totalFetched` 是查询到的总行数，`rows` 才是截断后的数据。

### 值序列化

- `bigint`、`numeric` 返回字符串，避免精度丢失
- `float8` 的 `NaN` / `Infinity` 返回字符串，不会变成 `null`
- PostgreSQL 的 `date` 返回 `YYYY-MM-DD` 原文，`timestamp` 返回不带时区的原文，`timestamptz` 返回 ISO 8601 字符串
- `bytea` / BLOB 返回 `{"type":"Buffer","encoding":"base64","data":"..."}`
- `json` / `jsonb` 返回已解析对象，数组类型返回 JSON 数组，`interval` 返回 `{days,hours,minutes,seconds}` 对象
- 同名列在 `columns` 中全部保留，`rows` 中后者覆盖前者，查询时用别名区分

## 批量与事务

```json
{
  "connection": {"host":"127.0.0.1","port":3306,"database":"app","user":"app","password":"secret"},
  "sql": ["UPDATE accounts SET balance = balance - 10 WHERE id = 1", "UPDATE accounts SET balance = balance + 10 WHERE id = 2"],
  "transaction": true
}
```

Oracle 隐式开启事务，驱动会跳过 BEGIN，提交和回滚语义一致。

## NDJSON 流式

请求头加 `Accept: application/x-ndjson`：

- 首行 `{"type":"meta","columns":[...],"rowCount":1,"command":"SELECT","duration":3}`
- 其后每行 `{"type":"row","data":{...}}`
- 该模式下 `maxRows` 上限提高到 10000
- 响应头 `X-Dbx-Streaming: buffered` 表示服务端一次性取回后分行输出，不是游标级流式

## 连接测试

```bash
curl -fsS -X POST "$DB_POST_URL/api/ping" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"dbType":"postgres","connection":{"host":"127.0.0.1","port":5432,"database":"app","user":"app","password":"secret"}}'
```

返回 `{"ok":true,"data":{"ok":true,"duration":3,"serverVersion":"PostgreSQL 16.1 ..."}}`。Oracle 账号没有系统视图权限时 `serverVersion` 可能为空，这不代表连接失败。

## 注意

- `columns[].dataType` 已规范化：PostgreSQL、MySQL、SQL Server 返回小写可读类型名，Oracle 保留大写原生名（如 `VARCHAR2`），SQLite 返回声明类型；映射表未收录的类型返回原始 OID 数字字符串
- 连接阶段错误（认证失败、库不存在、SSL 不匹配、连接数耗尽、连接超时）统一返回 `CONNECTION_ERROR`，应先核对地址、端口和账号，不要原样重试
- MySQL 服务端超时：MySQL 用 `MAX_EXECUTION_TIME`，MariaDB 用 `max_statement_time`，驱动自动降级；两者都不支持时由客户端超时兜底
- Oracle 使用 thin 模式，需要 Oracle 12.1 及以上；11g 需要 Instant Client 的 thick 模式，当前不支持
- 写操作按 SKILL.md「写操作流程」生成审计文件并等用户确认，不得自动执行；无 WHERE 的 UPDATE/DELETE、DROP/TRUNCATE 需单独说明影响行数
- `EXPLAIN ANALYZE` 会真实执行后面的语句；`SELECT ... INTO`、`SELECT ... FOR UPDATE`、`WITH` 内含写语句、`nextval` / `setval` 都会写数据或加锁，一律按写操作处理
- 不在日志或回复中输出 Token、密码或完整连接串

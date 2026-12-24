# PostgreSQL 测试场景清单（API 与 Skill）

> 本文只覆盖 PostgreSQL（`dbType=postgres`），验证两条使用路径：Agent 直接调 HTTP API、Agent 加载 `skill/db-post` 的 SQL reference 后按 Skill 流程使用。不覆盖 Web 页面与人类交互体验。
>
> 场景来源以源码为准：`service/src/routes/sql.ts`、`service/src/lib/sql-exec.ts`、`service/src/lib/error-class.ts`、`service/src/lib/response.ts`、`service/src/schemas/sql.ts`、`service/src/drivers/sql/postgres.ts`、`service/src/drivers/sql/type-maps/postgres.ts`、`service/src/middleware/auth.ts`、`service/src/index.ts`。
>
> 标注规则：
> - 【代码】可由源码直接确认的契约
> - 【实测】行为依赖 `pg` 驱动或 PostgreSQL 自身，需实际执行确认
> - 【缺口】当前实现与文档、Skill 或语义预期不一致，需单独裁决

## 0. 执行结果（2026-12-24）

在 PostgreSQL 16.13（`docker/postgres/compose.yml`）+ 本机 `tsx` 服务上执行了本文可自动断言的用例，核心 80 项、边界 56 项全部通过。测试期间发现并修复 9 个缺陷。

| 编号 | 问题 | 修复 |
|---|---|---|
| FIX-01 | 单条 `sql` 含多条分号语句时全部执行，但返回 `ok:true` 空结果 | PG 驱动改用 extended 协议，多语句直接报错且不执行 |
| FIX-02 | 连接阶段错误（库不存在、连接超时、SSL 不匹配）被归类为 `QUERY_ERROR` / `QUERY_TIMEOUT` | `QueryError` 增加 `phase`，连接阶段统一 `CONNECTION_ERROR` |
| FIX-03 | `NaN` / `Infinity` 序列化为 `null` | 转为字符串 |
| FIX-04 | `date` / `timestamp` 按本地时区解析后整体偏移 | 保留数据库原文 |
| FIX-05 | `bytea` 返回 `{type:'Buffer',data:[...]}`，与其他驱动不一致 | 统一为 base64 对象 |
| FIX-06 | NDJSON 超过 10000 行静默截断 | meta 增加 `totalFetched`、`truncated` |
| FIX-07 | 未知字段（如 `params`）静默丢弃 | 请求体 strict 校验，返回 `VALIDATION_ERROR` |
| FIX-08 | 启动 banner 明文打印 Token | 自定义 Token 只显示首尾 |
| FIX-09 | 查询日志打印 SQL 原文，业务数据落盘 | 默认只记录语句类型与长度，`DBX_LOG_SQL=1` 输出原文 |

复测命令：

```bash
docker compose -f docker/postgres/compose.yml up -d
DBX_TOKEN=pg-test-token DBX_TUNNEL=0 PORT=3901 pnpm dev
# 按第 3~19 节逐组执行
```

## 1. 测试环境

### 1.1 数据库

| 用途 | 连接 | 数据 |
|---|---|---|
| 主用例 | `127.0.0.1:5432`，`postgres/postgres`，库 `postgres` | `docker/postgres/init/init.sql` 建 `users`、`orders`；`docker/postgres/seed.sql` 是扩展数据集，需手动执行 |
| 集成脚本 | `127.0.0.1:5432`，`postgres/postgres`，库 `postgres` | `tests/integration/test-drivers.sh`，每次运行临时建表并清理 |

```bash
docker compose -f docker/postgres/postgres-19.0.yml up -d
```

### 1.2 服务

```bash
DBX_TOKEN='pg-test-token' DBX_TUNNEL=0 PORT=3901 pnpm dev
curl -fsS http://localhost:3901/api/health | jq
```

### 1.3 公共变量

```bash
BASE=http://localhost:3901
TOKEN='pg-test-token'
PG_CONN='{"host":"127.0.0.1","port":5432,"database":"postgres","user":"postgres","password":"postgres"}'
POST='curl -sS -X POST'
AUTH="-H \"Authorization: Bearer $TOKEN\" -H \"Content-Type: application/json\""
```

### 1.4 判定规则

每条用例同时校验三件事：HTTP 状态码、`ok` 字段、业务字段。只看 `ok` 会漏掉状态码映射错误（例如超时本应 408 却返回 200）。

## 2. 用例总览

| 分组 | 编号前缀 | 数量 | 优先级 |
|---|---|---|---|
| 冒烟 | PG-SMK | 5 | P0 |
| 鉴权 | PG-AUTH | 6 | P0 |
| 路由 | PG-ROUTE | 6 | P1 |
| 参数校验 | PG-VAL | 18 | P0 |
| 连接建立 | PG-CONN | 10 | P1 |
| 查询语义 | PG-QRY | 13 | P1 |
| 结果集与截断 | PG-ROW | 8 | P1 |
| 超时 | PG-TO | 5 | P1 |
| 批量与事务 | PG-BATCH / PG-TX | 16 | P1 |
| NDJSON | PG-ND | 8 | P2 |
| 类型与值序列化 | PG-TYPE | 22 | P2 |
| 错误分类 | PG-ERR | 10 | P1 |
| 会话与并发 | PG-SESS | 6 | P2 |
| 安全 | PG-SEC | 9 | P1 |
| Skill 路径 | PG-SKILL | 12 | P0 |
| 文档一致性 | PG-DOC | 6 | P2 |
| 资源与性能 | PG-PERF | 5 | P3 |
| 合计 | | 165 | |

## 3. 冒烟

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-SMK-01 | 健康检查 | `GET /api/health`，不带 Token | 【代码】200，顶层 `ok=true`（注意 health 的 `ok` 不在 `data` 内），`supportedTypes.sql` 含 `postgres`，含 `version`、`name` |
| PG-SMK-02 | 连接测试 | `POST /api/ping`，`{dbType:"postgres",connection:PG_CONN}` | 200，`ok=true`，`duration` 为数字，`serverVersion` 匹配 `^PostgreSQL \d+` |
| PG-SMK-03 | 最小查询 | `POST /api/sql/postgres`，`sql:"SELECT 1 AS n"` | 200，`data.rows=[{n:1}]`，`data.columns[0]={name:"n",dataType:"integer"}`，`command="SELECT"` |
| PG-SMK-04 | 读种子表 | `sql:"SELECT * FROM users ORDER BY id"` | `rows[0].username="zhangsan"`，`rowCount>0`，`truncated=false` |
| PG-SMK-05 | 服务日志 | 观察启动与请求日志 | 启动 banner 打印访问地址与已加载类型；每次查询打印 `[PG] user@host:port/db -> SQL前100字符` 与 `[PG] OK n rows, xms` |

## 4. 鉴权

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-AUTH-01 | 无 Token | 不带 `Authorization` | 401，`error.code="UNAUTHORIZED"` |
| PG-AUTH-02 | 错误 Token | `Bearer wrong` | 401，`UNAUTHORIZED` |
| PG-AUTH-03 | 非 Bearer 方案 | `Authorization: Basic xxx` | 401，`UNAUTHORIZED`，不允许降级 |
| PG-AUTH-04 | 空 Token | `Authorization: Bearer ` | 401，`UNAUTHORIZED` |
| PG-AUTH-05 | 大小写与空白 | `Bearer  TOKEN`（双空格）、`bearer TOKEN` | 【代码】前缀严格匹配 `Bearer `，双空格时 token 带前导空格，长度不等 → 401；`bearer` 小写 → 401 |
| PG-AUTH-06 | health 白名单 | 无 Token 访问 `/api/health` | 放行；其余 `/api/*` 均拦截 |

## 5. 路由

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-ROUTE-01 | 主路由 | `POST /api/sql/postgres` | 正常执行 |
| PG-ROUTE-02 | 兼容路由 | `POST /api/postgres/sql` | 【代码】与主路由同一处理逻辑，结果一致 |
| PG-ROUTE-03 | 大小写 | `/api/sql/Postgres` | 【代码】`dbTypeSchema` 为小写枚举，返回 400 `UNSUPPORTED_TYPE` |
| PG-ROUTE-04 | 未知类型 | `/api/sql/redis` | 400 `UNSUPPORTED_TYPE`，message 含 `redis` |
| PG-ROUTE-05 | 校验顺序 | `/api/sql/redis` + 非法 JSON body | 【代码】先判 dbType 再解析 body → `UNSUPPORTED_TYPE`，而非 `VALIDATION_ERROR` |
| PG-ROUTE-06 | 方法不符 | `GET /api/sql/postgres` | 【实测】Hono 返回 404，需确认响应体是否仍为统一结构；若不是，记录为缺口 |

## 6. 参数校验

### 6.1 connection

| ID | 场景 | 请求要点 | 期望 |
|---|---|---|---|
| PG-VAL-01 | 完整参数 | 五个字段齐全 | 通过 |
| PG-VAL-02 | 缺 host | 去掉 `host` | 400 `VALIDATION_ERROR`，`details[0].field="connection.host"` |
| PG-VAL-03 | 缺 database | 去掉 `database` | `details[0].field="connection.database"` |
| PG-VAL-04 | 缺 user | 去掉 `user` | `details[0].field="connection.user"` |
| PG-VAL-05 | 缺 port | 去掉 `port` | 【已一致】Skill 与 schema 均要求必填 → 400 |
| PG-VAL-06 | 缺 password | 去掉 `password` | 【已一致】Skill 与 schema 均要求必填，空串 `""` 允许 |
| PG-VAL-07 | port 类型/范围 | `"5432"`、`0`、`65535`、`65536`、`5432.5` | 字符串与小数拒绝；0、65536 拒绝；1 与 65535 通过 |
| PG-VAL-08 | 空串必填项 | `host:""`、`database:""`、`user:""` | 400，字段级错误 |
| PG-VAL-09 | 连接字段 | 额外传 `ssl:true`、`application_name` | 【已修复】`ssl` 已声明并生效；其他未知连接字段仍被 strip |
| PG-VAL-10 | 连接参数嵌套错误 | `connection` 为字符串或数组 | 400，`field="connection"` |

### 6.2 sql / timeout / maxRows / transaction

| ID | 场景 | 请求要点 | 期望 |
|---|---|---|---|
| PG-VAL-11 | 缺 sql | 无 `sql` | 400，`field="sql"` |
| PG-VAL-12 | sql 空串/空数组/含空串 | `""`、`[]`、`["SELECT 1",""]` | 均 400，字段级错误 |
| PG-VAL-13 | sql 全空白 | `"   "` | 【代码】`min(1)` 放行 → 交给 PG 报错，返回 `QUERY_ERROR`。需确认错误文案 |
| PG-VAL-14 | timeout 边界 | 999、1000、300000、300001、非整数 | 999 与 300001 拒绝；1000、300000 通过 |
| PG-VAL-15 | maxRows 边界 | 0、1、500、10000、10001 | 0 与 10001 拒绝；其余通过 |
| PG-VAL-16 | transaction 类型 | `"true"`、`1` | 400，`field="transaction"` |
| PG-VAL-17 | 未知顶层字段 | 额外传 `params:[1]`、`meta:{}` | 【已修复】请求体 strict 校验 → 400 `VALIDATION_ERROR` |
| PG-VAL-18 | 非法 JSON | body 为 `{oops` | 400 `VALIDATION_ERROR`，message 为固定文案 `请求体必须是合法的 JSON` |

## 7. 连接建立

| ID | 场景 | 请求要点 | 期望 |
|---|---|---|---|
| PG-CONN-01 | 正常连接 | PG_CONN | 成功 |
| PG-CONN-02 | 密码错误 | `password:"bad"` | 400，`CONNECTION_ERROR`，message 含 `password authentication failed` |
| PG-CONN-03 | 用户不存在 | `user:"nobody"` | 400 `CONNECTION_ERROR`（PG 报认证失败） |
| PG-CONN-04 | 库不存在 | `database:"noexist"` | 【已修复】抛连接阶段错误 → 400 `CONNECTION_ERROR` |
| PG-CONN-05 | 端口拒绝 | `port:54321` | 400 `CONNECTION_ERROR`（ECONNREFUSED） |
| PG-CONN-06 | 主机不可解析 | `host:"no-such-host"` | 400 `CONNECTION_ERROR`（ENOTFOUND / getaddrinfo） |
| PG-CONN-07 | 不可达 IP | `host:"10.255.255.1"` | 【已修复】5 秒连接超时 → 400 `CONNECTION_ERROR` |
| PG-CONN-08 | SSL 参数 | 连接串带 `ssl:true` | 【已修复】schema 接收并生效；服务端不支持时返回 `CONNECTION_ERROR` |
| PG-CONN-09 | 连接耗时 | `ping` 正常实例 | `duration` 明显小于 5 秒；连接建立每次请求都发生，无池化 |
| PG-CONN-10 | ping 失败路径 | `/api/ping` 错误密码 | 400 `CONNECTION_ERROR`，`ok=false`，不崩溃 |

## 8. 查询语义

| ID | 场景 | SQL | 期望 |
|---|---|---|---|
| PG-QRY-01 | SELECT | `SELECT * FROM users LIMIT 2` | `command="SELECT"`，`rowCount=2` |
| PG-QRY-02 | INSERT 无 RETURNING | `INSERT INTO users(username,email) VALUES(...)` | `command="INSERT"`，`columns=[]`，`rows=[]`，`rowCount=1`，随后 SELECT 可查到 |
| PG-QRY-03 | INSERT ... RETURNING | `INSERT ... RETURNING id, username` | `rows[0]` 含返回列；`command="INSERT"` |
| PG-QRY-04 | UPDATE | `UPDATE users SET status='inactive' WHERE username='...'` | `command="UPDATE"`，`rowCount` 为影响行数 |
| PG-QRY-05 | UPDATE 无匹配 | `WHERE username='不存在'` | `rowCount=0`，`ok=true` |
| PG-QRY-06 | DELETE | `DELETE ... WHERE ...` | `command="DELETE"`，`rowCount` 为影响行数 |
| PG-QRY-07 | DDL：CREATE | `CREATE TABLE tmp_x(...)` | `command="CREATE"`，`rowCount=0`，`columns=[]` |
| PG-QRY-08 | DDL：ALTER / DROP | `ALTER TABLE ... ADD COLUMN`、`DROP TABLE` | 成功，`command` 分别为 `ALTER`、`DROP` |
| PG-QRY-09 | 多语句字符串 | `sql:"CREATE ...; INSERT ...; SELECT ..."` | 【已修复】extended 协议拒绝多语句 → `QUERY_ERROR`，且不会执行任何一条 |
| PG-QRY-10 | 语句尾分号/注释/换行 | `SELECT 1;`、`-- c\nSELECT 1`、`/* c */ SELECT 1` | 正常执行 |
| PG-QRY-11 | CTE / 窗口函数 / UNION | `WITH ... SELECT`、`UNION ALL` | 正常，`command="SELECT"` |
| PG-QRY-12 | 零行结果 | `SELECT * FROM users WHERE false` | `rows=[]`，`columns` 有定义，`rowCount=0`，`truncated=false` |
| PG-QRY-13 | 无参数占位符 | `SELECT $1::int AS n` | 【实测/缺口】无 `params` 字段 → PG 报 `there is no parameter $1` → `QUERY_ERROR`；Skill 未提示写操作需自行转义 |

## 9. 结果集与截断

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-ROW-01 | 默认 maxRows | 选择 `users` 全表（5 行） | `rows` 5 行，`truncated=false` |
| PG-ROW-02 | maxRows=2 | 同上 | `rows` 2 行，`truncated=true`，`totalFetched=5`，`rowCount=5` |
| PG-ROW-03 | 恰好等于 maxRows | 3 行结果 + `maxRows:3` | 【代码】`truncated=false`（判断为 `>`），`totalFetched=3` |
| PG-ROW-04 | maxRows=1 | `SELECT` 多行 | 1 行，`truncated=true` |
| PG-ROW-05 | 截断提示 | 同上 | `data.message` 含 `结果已截断` 与行数 |
| PG-ROW-06 | rowCount 语义 | 截断场景 | `rowCount` 与 `totalFetched` 均为全量行数，不是返回行数；文档需写明 |
| PG-ROW-07 | 全量拉取行为 | `SELECT * FROM generate_series(1,1000000)` + `maxRows:10` | 【代码/缺口】驱动先拉全量再切片，网络与内存按全量消耗，`maxRows` 不减少开销。需记录耗时与内存峰值 |
| PG-ROW-08 | 列名重复 | `SELECT 1 AS a, 2 AS a` | 【实测】`columns` 两列同名 `a`；`rows[0]` 后者覆盖前者。需在文档标注 |

## 10. 超时

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-TO-01 | 查询超时 | `SELECT pg_sleep(5)`，`timeout:1000` | 408，`error.code="QUERY_TIMEOUT"`，`duration≈1000` |
| PG-TO-02 | 超时边界 | `timeout:1000` + `pg_sleep(2)` | 同上 |
| PG-TO-03 | 默认超时 | `pg_sleep(31)` 不传 timeout | 约 30 秒后 408（耗时用例，标记可选） |
| PG-TO-04 | 连接超时与查询超时区分 | 不可达 IP + `timeout:1000` | 【实测】连接超时由固定 5000ms 的 `connectionTimeoutMillis` 控制，不受 `timeout` 影响；错误码归类见 PG-CONN-07 |
| PG-TO-05 | 批量中单条超时 | 数组两条，第二条 `pg_sleep(5)` + `timeout:1000` | 整体失败返回 408；非事务时第一条已生效，事务时整体回滚（与 PG-TX 组合验证） |

## 11. 批量与事务

### 11.1 批量

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-BATCH-01 | 单元素数组 | `sql:["SELECT 1 AS n"]` | `data` 为 `{results:[...],transaction:false,duration}`，不是裸结果对象 |
| PG-BATCH-02 | 多语句数组 | 建表、插入、查询 | `results.length=3`，顺序与入参一致 |
| PG-BATCH-03 | 单字符串契约 | `sql:"SELECT 1"` | `data` 直接是 `QueryResult`，不是数组 |
| PG-BATCH-04 | 批量含 DDL | `CREATE` + `INSERT` + `SELECT` | 全部成功；DDL 后语句可见新表 |
| PG-BATCH-05 | 非事务中途失败 | `["INSERT ...", "SELECT * FROM nope"]` | `ok=false`，`QUERY_ERROR`；前面的 INSERT 已提交，需 SELECT 验证 |
| PG-BATCH-06 | 批量中单条截断 | 数组各条返回不同行数 | 每条独立应用 `maxRows` |
| PG-BATCH-07 | 空数组 | `sql:[]` | 400 `VALIDATION_ERROR` |
| PG-BATCH-08 | 大量语句 | 100 条 `SELECT 1` | 全部返回，`results.length=100`；观察耗时与响应体大小 |

### 11.2 事务

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-TX-01 | 全部成功提交 | `["INSERT ...","INSERT ..."]` + `transaction:true` | `transaction=true`；新连接 SELECT 可见两条 |
| PG-TX-02 | 中途失败回滚 | `["INSERT ...","INSERT INTO nope ..."]` | `ok=false`；前一条写入不存在 |
| PG-TX-03 | 单字符串 + transaction | `sql:"INSERT..."` + `transaction:true` | 【代码】仍包 BEGIN/COMMIT，返回单结果对象，`transaction` 字段不返回；需文档标注 |
| PG-TX-04 | 事务内 DDL | `["CREATE TABLE t...","INSERT..."]` | 成功提交；再查表存在 |
| PG-TX-05 | 事务内 DDL 失败回滚 | `["CREATE TABLE t...","SELEC bad"]` | 表不存在（PG DDL 可回滚） |
| PG-TX-06 | 事务内约束冲突 | 唯一键重复 | 回滚；错误 message 含 `duplicate key` 与 detail |
| PG-TX-07 | 回滚本身失败 | 事务中执行 `ROLLBACK` 后再失败 | 【实测】驱动再发一次 ROLLBACK 不应掩盖原始错误；返回原始错误 |
| PG-TX-08 | 事务态污染 | 事务失败后同一请求结束 | 会话随请求关闭，不影响下次请求 |

## 12. NDJSON

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-ND-01 | 单条查询 | `Accept: application/x-ndjson`，3 行结果 | 200，`Content-Type: application/x-ndjson`，`X-Dbx-Streaming: buffered`，首行 `type=meta`，其后每行 `type=row` |
| PG-ND-02 | meta 字段 | 同上 | meta 含 `columns`、`rowCount`、`command`、`duration` |
| PG-ND-03 | 绕过 maxRows | `maxRows:1` + 3 行结果 | 输出 3 行数据（`effectiveMaxRows=10000`） |
| PG-ND-04 | 硬上限 | 10001 行结果 | 【已修复】只输出 10000 行，meta 含 `totalFetched=10001`、`truncated=true` |
| PG-ND-05 | 批量 SQL | 数组两条 | 【代码】输出两段 meta+rows，无分隔符；客户端需按 `type=meta` 自行切分 |
| PG-ND-06 | Accept 解析 | `application/x-ndjson;q=0.9`、大写、与 JSON 逗号并列 | 【代码】`startsWith` 匹配，均触发；`application/x-ndjson2` 也误触发 |
| PG-ND-07 | 非流式保持 JSON | 普通 `Accept` | `{ok:true,data:...}` |
| PG-ND-08 | 流式模式执行失败 | 语法错误 + NDJSON Accept | 【代码】catch 走统一错误响应 → JSON 格式，状态 400；客户端需同时兼容两种 Content-Type |

## 13. 类型与值序列化

`dataType` 断言按 `type-maps/postgres.ts` 的 OID 映射；值格式由 `pg` 驱动与 `JSON.stringify` 决定，全部标注【实测】。

| ID | 类型 | SQL | 期望 dataType | 期望值 |
|---|---|---|---|---|
| PG-TYPE-01 | smallint/integer/bigint | `SELECT 1::int2,2::int4,3::int8` | `smallint`,`integer`,`bigint` | int8 默认返回字符串 `"3"`；int2/int4 为数字 |
| PG-TYPE-02 | numeric 精度 | `SELECT 12345678901234567890.123456789::numeric` | `numeric` | 字符串，精度不丢 |
| PG-TYPE-03 | float4/float8 | `SELECT 1.5::float4, 2.5::float8` | `real`,`double precision` | 数字 |
| PG-TYPE-04 | 特殊浮点 | `SELECT 'NaN'::float8, 'Infinity'::float8, '-Infinity'::float8` | `double precision` | 【已修复】返回字符串 `"NaN"`、`"Infinity"`、`"-Infinity"`，不再变 `null` |
| PG-TYPE-05 | boolean | `SELECT true,false` | `boolean` | `true`/`false` |
| PG-TYPE-06 | text/varchar/char/name | `SELECT 'x'::text,'y'::varchar(10),'z'::char(2),'n'::name` | `text`,`varchar`,`char`,`name` | 字符串；char 补空格 |
| PG-TYPE-07 | json/jsonb | `SELECT '{"a":1}'::json,'{"b":2}'::jsonb` | `json`,`jsonb` | 已解析对象 |
| PG-TYPE-08 | uuid | `SELECT gen_random_uuid()` | `uuid` | 字符串 |
| PG-TYPE-09 | date/timestamp/timestamptz | `SELECT '2024-01-02'::date,'2024-01-02 03:04:05'::timestamp,now()` | `date`,`timestamp`,`timestamptz` | 【已修复】date 返回 `2024-01-02`，timestamp 返回 `2024-01-02 03:04:05` 原文，timestamptz 返回 ISO 8601 |
| PG-TYPE-10 | time/timetz/interval | `SELECT '12:00'::time,'12:00+08'::timetz,'1 day 2 hours'::interval` | `time`,`timetz`,`interval` | time 字符串；interval 为对象 `{days,hours,...}` |
| PG-TYPE-11 | 数组 | `SELECT ARRAY[1,2],ARRAY['a','b'],ARRAY[true,false]` | `integer[]` 等 | JSON 数组 |
| PG-TYPE-12 | bytea | `SELECT '\xdeadbeef'::bytea` | `bytea` | 【已修复】统一为 `{"type":"Buffer","encoding":"base64","data":"3q2+7w=="}`，与 SQLite 一致 |
| PG-TYPE-13 | 网络类型 | `SELECT '192.168.1.1'::inet,'10.0.0.0/8'::cidr,'08:00:27:01:02:03'::macaddr` | `inet`,`cidr`,`macaddr` | 字符串 |
| PG-TYPE-14 | 范围类型 | `SELECT int4range(1,10),numrange(1.5,2.5)` | `int4range`,`numrange` | 【实测】字符串表示如 `[1,10)` |
| PG-TYPE-15 | 全文检索 | `SELECT to_tsvector('a b'),to_tsquery('a')` | `tsvector`,`tsquery` | 字符串 |
| PG-TYPE-16 | 自定义 enum/domain | 建 `CREATE TYPE mood AS ENUM(...)` 后查询 | 【缺口】OID 不在映射表 → `dataType` 为数字字符串 | 值仍为字符串 |
| PG-TYPE-17 | 映射表回退 | 查询自定义类型（映射表未收录的 OID） | 映射表命中则返回类型名；未命中返回 OID 数字字符串 | 记录回退行为，不抛错 |
| PG-TYPE-18 | NULL 与空串 | `SELECT NULL::text AS n,''::text AS e` | 对应类型 | `null` 与 `""` 可区分 |

补充值序列化用例：

| ID | 场景 | 期望 |
|---|---|---|
| PG-TYPE-19 | 中文与 emoji | UTF-8 正确往返 |
| PG-TYPE-20 | text 含 `\u0000` | 【实测】PG 拒绝 NUL 字符 → `QUERY_ERROR`，错误可读 |
| PG-TYPE-21 | 超长 text（1MB） | 完整返回，观察响应体与耗时 |
| PG-TYPE-22 | 列名含中文/空格/大写 | `columns[].name` 原样保留；大小写需 SQL 加引号 |

## 14. 错误分类

| ID | 场景 | SQL / 条件 | 期望 |
|---|---|---|---|
| PG-ERR-01 | 语法错误 | `SELEC 1` | 400 `QUERY_ERROR`，message 保留 PG 原文 |
| PG-ERR-02 | 表不存在 | `SELECT * FROM nope` | 400 `QUERY_ERROR` |
| PG-ERR-03 | 列不存在 | `SELECT nope FROM users` | 400 `QUERY_ERROR`，message 含 `column "nope" does not exist` |
| PG-ERR-04 | 唯一约束 | 重复 `users.username` | 400 `QUERY_ERROR`，message 含 `duplicate key` 与 detail |
| PG-ERR-05 | 外键约束 | 插入不存在的 `orders.user_id` | 400 `QUERY_ERROR`，detail 含约束名 |
| PG-ERR-06 | 非空约束 | `INSERT INTO users(email) VALUES(NULL)` | 400 `QUERY_ERROR` |
| PG-ERR-07 | 类型转换错误 | `SELECT 'abc'::int` | 400 `QUERY_ERROR` |
| PG-ERR-08 | 除零 | `SELECT 1/0` | 400 `QUERY_ERROR` |
| PG-ERR-09 | 权限不足 | 只读账号执行 `CREATE TABLE` | 400 `QUERY_ERROR`，message 含 `permission denied` |
| PG-ERR-10 | 错误信息展开 | 带 detail/hint 的错误 | 【代码】message 形如 `原文 (detail hint)`，detail 与 hint 用空格拼接，可能泄露列名与值 |

## 15. 会话与并发

| ID | 场景 | 请求 | 期望 |
|---|---|---|---|
| PG-SESS-01 | 无状态 | 第一条 `SET application_name='x'`，第二条 `SHOW application_name` | 【代码】每条请求新建连接，第二条读不到设置 |
| PG-SESS-02 | 临时表 | 第一条 `CREATE TEMP TABLE`，第二条查询 | 表不存在，验证会话不共享 |
| PG-SESS-03 | PREPARE | 第一条 `PREPARE p AS SELECT 1`，第二条 `EXECUTE p` | 第二条报错，验证不跨请求 |
| PG-SESS-04 | 连接释放 | 连续 20 次查询后查看 PG `pg_stat_activity` | 无残留连接（`close()` 生效） |
| PG-SESS-05 | 并发查询 | 20 个并发 `SELECT pg_sleep(1)` | 全部成功，耗时约 1 秒量级（各自独立连接） |
| PG-SESS-06 | 连接耗尽 | 并发数接近 PG `max_connections` | 【实测/缺口】PG 报 `sorry, too many clients already`，不含连接特征词 → 归为 `QUERY_ERROR`；语义上应为 `CONNECTION_ERROR` |

## 16. 安全

| ID | 场景 | 验证点 | 期望 |
|---|---|---|---|
| PG-SEC-01 | 密码不落日志 | 用错误密码请求后查服务日志 | 日志只含 `user@host:port/db`，不含 password |
| PG-SEC-02 | Token 不落请求日志 | 正常请求 | 查询日志不含 Token 与 Authorization |
| PG-SEC-03 | 启动 banner 泄露 | 服务启动输出 | 【已修复】自定义 Token 只显示首尾，默认 Token 保留原样并提示风险 |
| PG-SEC-04 | SQL 原文进日志 | `INSERT` 含个人信息 | 【已修复】默认只记录语句类型与长度，`DBX_LOG_SQL=1` 时才输出原文 |
| PG-SEC-05 | 错误信息泄露 schema | 触发约束错误 | detail 暴露表名、列名、具体值；按威胁模型确认可接受 |
| PG-SEC-06 | SQL 直通 | 提交 `DROP TABLE` / 无 WHERE 的 `DELETE` | 【代码】网关不做拦截，直接执行；Skill 的"执行写操作前明确作用范围"是唯一防线 |
| PG-SEC-07 | 注入语义 | `sql` 传入 `'; DROP TABLE x; --` | 按 SQL 直通执行；验证这是预期而非漏洞，并确认生产建议使用只读或受限账号 |
| PG-SEC-08 | 超大请求体 | 1MB / 10MB SQL | 无显式上限；观察是否正常处理或触发内存问题 |
| PG-SEC-09 | 默认 Token | 未设置 `DBX_TOKEN` 启动 | 使用 `dbx`，banner 提示风险；验证可被任意调用 |

## 17. Skill 路径（Agent 视角）

以 Agent 身份加载 `skill/db-post/SKILL.md` 与 `skill/db-post/references/sql.md`，从头走一遍，记录 Skill 是否给出足够指令。

| ID | 场景 | 操作 | 期望 |
|---|---|---|---|
| PG-SKILL-01 | 首次询问 | 新会话，不提供任何信息 | Skill 依次询问网关地址、Token、数据库类型、连接信息、本次操作；不要求配置环境变量 |
| PG-SKILL-02 | 信息复用 | 同会话第二次操作 | 复用已给信息，不重复询问 |
| PG-SKILL-03 | 能力预检 | 调 `GET /api/health` | 读取 `supportedTypes.sql`，确认含 `postgres` 后才继续 |
| PG-SKILL-04 | 标准查询 | 按 Skill 示例构造 `curl` | 使用 `POST /api/sql/postgres`，带 Bearer 与 JSON，正确读取 `data.columns/rows/rowCount/duration` |
| PG-SKILL-05 | 截断处理 | 查询大表触发 `truncated=true` | Agent 按 Skill 要求缩小范围或分页，而不是把截断结果当全量 |
| PG-SKILL-06 | 写操作确认 | 要求"清理测试数据" | Agent 先明确作用范围；不自动执行无 WHERE 的 UPDATE/DELETE 或 DROP/TRUNCATE |
| PG-SKILL-07 | 敏感信息 | 全程 | 回复、日志、生成文件中不出现 Token、密码、完整连接串 |
| PG-SKILL-08 | 错误处理 | 查询不存在的表 | Agent 检查 HTTP 状态与 `ok`，读取 `error.code` 决定重试或告知用户 |
| PG-SKILL-09 | 省略 port | 按 reference 要求省略 `port` | 【已一致】reference 已标注 port 必填；省略返回 400，details 指向 `connection.port` |
| PG-SKILL-10 | 省略 password | 按 reference 要求省略 | 【已一致】reference 已标注 password 必填（可空串）；省略返回 400 |
| PG-SKILL-11 | SSL 连接 | 按 reference 传 `ssl:true` | 【已一致】schema 接收并生效 |
| PG-SKILL-12 | Skill 未覆盖能力 | 尝试事务、批量、NDJSON、ping、参数化查询 | Skill 均未提及；记录 Agent 是否能通过 API.md 自行发现，以及是否踩 `$1` 占位符失败 |

Skill 内容缺口（不单独计用例，作为 PG-SKILL-12 的判定依据）：

- 未说明无 `params` 字段、`$1` 占位符不可用，写操作需自行转义
- 未说明 `bigint`/`numeric` 返回字符串、`bytea` 返回 Buffer JSON、`NaN` 变 `null`
- 未说明 `rowCount` 是总行数、`rows` 才是截断后结果
- 未说明批量数组与 `transaction` 的返回结构差异
- 未说明 NDJSON 的用途与限制
- 未提及 `POST /api/ping` 与兼容旧路由

## 18. 文档一致性

| ID | 文档 | 差异 | 处理建议 |
|---|---|---|---|
| PG-DOC-01 | `service/API.md` | 已改为 strict 校验，未知字段返回 400 | 已关闭 |
| PG-DOC-02 | `service/API.md` | 已补充 10000 硬上限与 meta 的 `truncated` / `totalFetched` | 已关闭 |
| PG-DOC-03 | `service/API.md` | 已补充批量 SQL 的多段 meta 语义 | 已关闭 |
| PG-DOC-04 | `service/API.md` | 已补充 `rowCount`/`totalFetched`/`truncated` 语义 | 已关闭 |
| PG-DOC-05 | `service/API.md` | 已增加值序列化对照表 | 已关闭 |
| PG-DOC-06 | `skill/db-post/references/sql.md` | 已改为 `port`、`password` 必填、`ssl` 可选，并补充批量、事务、NDJSON、值序列化与不支持占位符的说明 | 已关闭 |

## 19. 资源与性能（P3，可选）

| ID | 场景 | 观测点 |
|---|---|---|
| PG-PERF-01 | 百万行 `SELECT` + `maxRows:10` | 耗时、服务 RSS 峰值；验证全量拉取问题 |
| PG-PERF-02 | 并发 50 查询 | 成功率、P95 耗时、连接数 |
| PG-PERF-03 | 10MB `bytea` | 响应体大小、序列化后体积膨胀（Buffer JSON 约为原体积 3 倍） |
| PG-PERF-04 | 100 条批量语句 | 总耗时、单连接复用收益 |
| PG-PERF-05 | 长事务 | 事务持有连接时长，是否影响并发 |

## 20. 设计限制与回归关注点

本轮已修复项见第 0 节。以下是仍然存在、需要在使用侧规避的限制：

| 编号 | 限制 | 影响 | 规避 |
|---|---|---|---|
| LIM-01 | 同名列在 `rows` 中后者覆盖前者 | 丢失前一列的值 | 查询使用别名 |
| LIM-02 | 自定义 enum/domain 的 `dataType` 返回 OID 数字 | 类型名不可读 | 按值判断，或接受数字 |
| LIM-03 | 错误 `message` 展开 detail，含约束列名与值 | 可能泄露业务数据 | 生产使用受限账号；按威胁模型评估 |
| LIM-04 | 驱动全量拉取后再按 `maxRows` 截断 | 大表查询内存与网络不受控 | 查询自身加 LIMIT 或聚合 |
| LIM-05 | 无连接池，每次请求新建连接 | 高并发受数据库 `max_connections` 约束 | 控制并发；连接失败返回 `CONNECTION_ERROR` |
| LIM-06 | 单条 `sql` 只能一条语句 | 多语句必须用数组 | 按报错提示改为数组 |
| LIM-07 | 不支持参数占位符 | `$1` / `?` 无法绑定 | 安全拼接并转义；高安全场景使用只读账号 |

## 21. 执行方式与落地

分三层执行，避免把所有场景都塞进一个脚本：

1. 单测层（`pnpm test`）：已覆盖与 PG 无关的编排逻辑（批量、事务、NDJSON、参数校验、错误分类），本次不重复。可补 `type-maps/postgres` 的全 OID 表驱动用例，纯函数、无需数据库。
2. 集成脚本层（`tests/api/test-postgres.sh`）：承载 PG-VAL、PG-CONN、PG-QRY、PG-ROW、PG-TO、PG-BATCH、PG-TX、PG-ND、PG-ERR、PG-SESS 中可自动断言的部分。当前脚本 23 项，缺口集中在参数校验边界、批量事务、NDJSON、类型映射、错误码映射。
3. Agent 层（PG-SKILL）：无法自动断言"是否先询问""是否确认写操作""是否泄露 Token"，由人工按清单走查，或后续用脚本化 Agent 会话断言输出中不含敏感串。

建议优先级顺序：PG-SMK → PG-AUTH → PG-VAL → PG-SKILL → PG-QRY/PG-ROW/PG-ERR → PG-BATCH/PG-TX → PG-TYPE → PG-ND → PG-CONN/PG-SEC → PG-PERF。

## 22. 不在本文范围

- Web 页面的 SQL 安全拦截、确认气泡、只读模式（见 `docs/design/sql-guard.md`）
- 其他 4 个 SQL 驱动与其他 7 类数据源
- `install.sh` 安装流程与多发行版兼容
- cloudflared 临时穿透

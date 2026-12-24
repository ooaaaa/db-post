# 写操作审计

涉及写操作时读本文件。读写边界、执行流程见 SKILL.md 的「只读与写操作」「写操作流程」「不可逆操作提醒」。

审计文件是意图记录，不是备份，也不能替代数据库自身的恢复能力。

## 目录与命名

- 目录：默认放在用户当前工作目录下的 `db-post-audit/`，不存在时创建；用户指定路径时以用户的为准，一次会话只确认一次
- 当前目录是 git 仓库时，先把目录加进 `.gitignore` 或改用仓库外路径
- 文件名：`{YYYYMMDD}-{操作内容}.{后缀}`
- 操作内容写清对象和动作，不用空格和标点，不超过 30 字
- 同一天出现同名文件时追加序号：`20261224-清理过期session键-2.redis`

| 数据源 | 后缀 | 示例 |
|---|---|---|
| SQL | `.sql` | `20261224-修改users表增加3个字段.sql` |
| MongoDB | `.js` | `20261224-orders集合回补状态字段.js` |
| Neo4j | `.cypher` | `20261224-补建用户关注关系.cypher` |
| Redis | `.redis` | `20261224-清理过期session键.redis` |
| Elasticsearch | `.http` | `20261224-重建orders索引mapping.http` |
| HBase、Milvus、MQ | `.json` | `20261224-删除sink订单topic.json` |

## 文件结构

固定五段：头部注释块、预检、主操作、核对、原始代码；执行后追加执行结果块。

头部字段：

| 字段 | 说明 |
|---|---|
| 场景 | 为什么做这件事，一两句 |
| 数据源 | dbType、主机端口、库/表或 index/topic；写用户名，不写密码 |
| 操作时间 | 本地时间，带时区 |
| 影响范围 | 对象、预计行数或数据量、执行期间对可用性的影响 |
| 回滚 | 能还原的写反向语句或原值；不能还原的写「不可逆」和原因 |
| 备份 | 已备份写方式和位置；未备份写「未备份（用户已确认）」 |

正文要求：

- 每条语句上方写中文注释，说明这条语句做什么、为什么这么写
- 预检用只读语句，确认对象存在、当前结构、影响行数
- 核对放在主操作之后，用来验证结果符合预期
- 末尾「原始代码」是去掉中文注释的原样代码，便于直接执行和 diff
- 业务数据用 `<已脱敏>` 占位，不把手机号、证件号、金额、消息体写进文件
- 按文件内容执行时，要按对应 reference 转成网关请求，**不要直连数据库**；文件里的语法记录的是逻辑操作

## 文件状态

- 生成后末尾没有「执行结果」块：待确认或未执行
- 执行后必须追加结果块，文件才算闭环
- 语句被改动时新建文件，旧文件按各自的注释符号在头部加「状态：已作废（原因）」，不要原地修改

## SQL 模板

```sql
-- 场景：订单列表按创建时间查询慢，为 orders 增加 created_at 索引
-- 数据源：postgres db-prod:5432/orders，用户 app
-- 操作时间：2026-12-24 16:20:11 +08:00
-- 影响范围：orders 表约 1200 万行；建索引期间写入变慢，预计 3～5 分钟
-- 回滚：DROP INDEX CONCURRENTLY idx_orders_created_at;
-- 备份：未备份（用户已确认）
-- ============================================================

-- 预检：确认索引尚不存在，避免重复创建
SELECT indexname FROM pg_indexes
WHERE tablename = 'orders' AND indexname = 'idx_orders_created_at';

-- 主操作：并发建索引，不阻塞写入；CONCURRENTLY 不能在事务块内执行，单独提交
CREATE INDEX CONCURRENTLY idx_orders_created_at ON orders (created_at);

-- 核对：索引已生效
SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'orders';

-- ============================================================
-- 原始代码
CREATE INDEX CONCURRENTLY idx_orders_created_at ON orders (created_at);
```

带 `WHERE` 的 `UPDATE` / `DELETE` 先跑同条件的 `SELECT COUNT(*)`，把行数写进影响范围；被覆盖的旧值要能还原时，把反向语句或原值写进「回滚」。多条 DML 用 `transaction: true` 一起提交。

## Redis 模板

```redis
# 场景：清理已过期的 session 键，释放内存
# 数据源：redis cache-prod:6379 db=2
# 操作时间：2026-12-24 17:05:40 +08:00
# 影响范围：匹配 session:* 的键，预计 3000 个，删除后该批用户需重新登录
# 回滚：不可逆，键值删除后无法还原
# 备份：未备份（用户已确认）
# ============================================================

# 预检：SCAN 一次只返回一批键，必须循环 SCAN 直到游标回到 0 才能数出总数
# 不要用 KEYS *；下面记的是起点，实际执行时逐轮累加计数
SCAN 0 MATCH session:* COUNT 1000

# 主操作：按预检收集到的键分批 DEL，单次不超过 100 个，避免阻塞
DEL session:8f3a1c <已脱敏>
```

## MongoDB 模板

网关执行的是原生 MongoDB 命令 JSON，不是 mongo shell 语法，shell 里的链式写法不能直接执行。

```js
// 场景：orders 集合补齐缺失的 status 字段
// 数据源：mongodb mongo-prod:27017/shop，用户 app
// 操作时间：2026-12-24 17:30:02 +08:00
// 影响范围：orders 集合中 status 字段缺失的文档，预计 8 万条
// 回滚：不可逆，原本「字段缺失」的状态无法用命令还原
// 备份：未备份（用户已确认）
// ============================================================

// 预检：统计缺 status 的文档数量
{"count":"orders","query":{"status":{"$exists":false}}}

// 主操作：为缺失字段的文档批量补默认值 pending
{"update":"orders","updates":[{"q":{"status":{"$exists":false}},"u":{"$set":{"status":"pending"}},"multi":true}]}

// 核对：确认已无缺失字段的文档
{"count":"orders","query":{"status":{"$exists":false}}}

// ============================================================
// 原始代码
{"update":"orders","updates":[{"q":{"status":{"$exists":false}},"u":{"$set":{"status":"pending"}},"multi":true}]}
```

## Elasticsearch 模板

文件里记的是逻辑 HTTP 操作；实际执行要转成网关请求体 `{"connection":...,"method":"PUT","path":"/orders/_mapping","body":{...}}`，不要直连 ES 端口。

```http
# 场景：orders 索引新增 keyword 子字段用于聚合
# 数据源：elasticsearch es-prod:9200，索引 orders
# 操作时间：2026-12-24 18:00:12 +08:00
# 影响范围：mapping 变更只对新写入文档生效，历史数据需 reindex 才能聚合
# 回滚：不可逆，mapping 字段只能新增不能删除
# 备份：未备份（用户已确认）
# ============================================================

# 预检：读取当前 mapping，确认字段不存在
GET /orders/_mapping

# 主操作：新增 status.keyword 子字段
PUT /orders/_mapping
{"properties":{"status":{"type":"text","fields":{"keyword":{"type":"keyword"}}}}}

# 核对：确认新字段已生效
GET /orders/_mapping
```

`_reindex`、`_update_by_query`、`_delete_by_query` 同样按模板写预检（先 `_count` 出影响文档数）和回滚。

## 执行与回写

用户确认后：

1. 按文件内容原样执行，不改语句、不加参数、不合并成一次请求
2. 执行失败时把 `error.code`、`error.message` 追加到文件末尾，不要自行改写语句重试
3. 执行成功后跑核对语句，把结果追加到文件末尾
4. 核对不符时立即停止，不做补偿写入，把现象写进文件并报告用户

追加格式：

```sql
-- ============================================================
-- 执行结果：成功 | 失败
-- 完成时间：2026-12-24 16:22:03 +08:00
-- 影响行数：3
-- 核对结果：idx_orders_created_at 已存在
-- 错误信息：QUERY_ERROR: relation "orders" does not exist（仅失败时）
```

## 危险操作附加要求

以下操作除常规审计外，确认时必须单独列出量化影响：

| 操作 | 必须说明 |
|---|---|
| 无 `WHERE` 的 `UPDATE` / `DELETE` | 表总行数、影响行数 |
| `TRUNCATE`、`DROP TABLE` / `DROP DATABASE` | 对象名、数据量、是否有依赖对象 |
| `FLUSHDB` / `FLUSHALL`、批量 `DEL` | 键数量、内存占用 |
| 删 Topic、`resetOffset` | 消息量、消费组积压、跳过未消费消息的条数 |
| 改列类型、缩短长度 | 存量数据是否会截断或溢出 |

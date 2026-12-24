---
name: db-post
description: 通过 db-post HTTP 网关操作 PostgreSQL、MySQL、SQLite、SQL Server、Oracle、Redis、MongoDB、Neo4j、Elasticsearch、HBase、Milvus、Kafka、RabbitMQ、RocketMQ
---

# db-post

数据库 HTTP 网关客户端。服务端部署在能访问数据库的内网机器上，客户端只发 HTTP 请求，不直连数据库端口。

## 使用前

优先读配置，其次问用户：

1. 在当前工作目录找 `.db-post.env`，只要有 `DB_POST_URL` 和 `DBX_TOKEN` 就直接用，不再询问
2. 文件不存在或缺字段时，只问缺的那几项，并给出示例格式
3. 再依次确认数据源类型、连接信息、本次要执行的操作

`.db-post.env` 格式为 `KEY=VALUE`，只认两个键，忽略注释和其它键：

```ini
# db-post 网关配置，含 Token，不要提交到仓库
DB_POST_URL=http://127.0.0.1:3901
DBX_TOKEN=9f2c8e1a7b4d4e0f
```

网关地址：完整的 `http(s)://host:port`，不带末尾斜杠、不带路径

- `http://127.0.0.1:3901`（服务默认端口 3901）
- `https://db-post.example.com:8443`

访问 Token：直接给字符串，不要带 `Bearer ` 前缀

- `9f2c8e1a7b4d4e0f`

询问示例：

> 当前目录没有找到 `.db-post.env`，请提供网关地址和访问 Token。地址形如 `http://127.0.0.1:3901`（含 `http://` 或 `https://` 和端口，不带末尾斜杠），Token 形如 `9f2c8e1a7b4d4e0f`（不需要带 `Bearer ` 前缀）。

收到后做归一化：地址去掉末尾 `/`，Token 去掉首尾空白和用户误带的 `Bearer ` 前缀，不做其它改写。

读 `.db-post.env` 时不要打印文件内容，不要回显 Token。文件缺失时，可以问用户是否要在当前目录生成，用户同意后再写，文件权限设为 600，并提醒用户把 `.db-post.env` 加进 `.gitignore`。

用户临时给的地址和 Token 只在当前会话使用，不写入文件、不写入日志、不在回复中回显；不要求用户配置环境变量。

调用前先请求 `GET $DB_POST_URL/api/health`，确认目标类型出现在 `supportedTypes` 的对应分组中。业务请求统一携带：

- `Authorization: Bearer $DBX_TOKEN`
- `Content-Type: application/json`

## 先读 reference，再构造请求

按下表读取对应文件。未读 reference 前不要发送请求，不要凭记忆写端点、连接参数、action 名或参数结构。

| 数据源 | reference | 端点 |
|---|---|---|
| PostgreSQL、MySQL、SQLite、SQL Server、Oracle | [references/sql.md](references/sql.md) | `POST /api/sql/{dbType}` |
| Redis、Valkey、Dragonfly、KeyDB | [references/redis.md](references/redis.md) | `POST /api/redis/command` |
| MongoDB、DocumentDB | [references/mongodb.md](references/mongodb.md) | `POST /api/mongodb/command` |
| Neo4j、Memgraph | [references/neo4j.md](references/neo4j.md) | `POST /api/neo4j/cypher` |
| Elasticsearch、OpenSearch | [references/elasticsearch.md](references/elasticsearch.md) | `POST /api/elasticsearch/request` |
| HBase | [references/hbase.md](references/hbase.md) | `POST /api/hbase/action` |
| Milvus、Zilliz Cloud | [references/milvus.md](references/milvus.md) | `POST /api/milvus/action` |
| Kafka、RabbitMQ、RocketMQ | [references/mq.md](references/mq.md) | `POST /api/mq/{mqType}/admin`、`POST /api/mq/{mqType}/message` |

一次会话涉及多个数据源时，逐个读取对应 reference，不要复用另一个数据源的连接参数。

## 响应判断

成功 `{"ok": true, "data": ...}`，失败 `{"ok": false, "error": {"code": "...", "message": "...", "details": [...]}}`。必须同时检查 HTTP 状态码和 `ok` 字段。

| code | HTTP | 含义 | 处理 |
|---|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败 | 读 `error.details[].field` 修正字段后重试 |
| `UNSUPPORTED_TYPE` | 400 | 不支持的 dbType / mqType | 读 `/api/health` 的 `supportedTypes` 确认 |
| `CONNECTION_ERROR` | 400 | 连接目标系统失败 | 核对地址、端口、账号，不要原样重试 |
| `QUERY_ERROR` | 400 | 操作执行错误 | 读 `message` 判断语法、权限或对象不存在 |
| `QUERY_TIMEOUT` | 408 | 操作超时 | 缩小查询范围或调大 `timeout` 后重试 |
| `UNAUTHORIZED` | 401 | Token 无效或缺失 | 重新向用户确认网关 Token |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 | 不要重试，向用户报告 |

## 只读与写操作

判断顺序：先看操作语义和作用路径，再看命令名与 HTTP 方法，**不按方法一刀切**。出现任一写特征，即按写操作处理。

只读操作直接执行，不用先问用户：

| 数据源 | 只读 |
|---|---|
| SQL | `SELECT`、`WITH ... SELECT`、`SHOW`、`EXPLAIN`（不带 `ANALYZE`）、`DESCRIBE`（MySQL / Oracle）、系统表与元数据查询 |
| Redis | `GET`、`MGET`、`HGETALL`、`SCAN`、`TTL`、`TYPE`、`EXISTS`、`LLEN`、`ZCARD`、`INFO` 等不改变数据的命令 |
| MongoDB | `find`、`count`、`distinct`、`listCollections`、`listIndexes`、`collStats`、`dbStats`、不带 `$out` / `$merge` 的 `aggregate` |
| Elasticsearch | 路径为 `_search`、`_count`、`_msearch`、`_cat/*`、`_stats`、`_explain`、`_field_caps`；`GET` 读 `_mapping` / `_settings` / `_cluster/health` |
| Neo4j | 只含 `MATCH ... RETURN`、不含写子句的 Cypher |
| HBase | `clusterStatus`、`listTables`、`listNamespaces`、`tableSchema`、`get`、`scan` |
| Milvus | `listDatabases`、`listCollections`、`describeCollection`、`describeIndex`、`getCollectionStats`、`query`、`search`、`hybridSearch` |
| MQ | `clusterInfo`、`listTopics`、`topicDetail`、`topicPartitions`、`topicRoute`、`topicStats`、`listConsumerGroups`、`consumerProgress`、`listExchanges`、`listBindings`、`queryBy*`、`peek` |

写操作一律走下面的流程，禁止自动执行：

- SQL：`INSERT`、`UPDATE`、`DELETE`、`MERGE`、`CREATE`、`ALTER`、`DROP`、`TRUNCATE`、`RENAME`、`GRANT`、`REVOKE`、`COMMENT`、`CALL`、`DO`；以及带写副作用的「读」语句：`EXPLAIN ANALYZE` 后接 DML / DDL、`SELECT ... INTO`、`SELECT ... FOR UPDATE`、`WITH` 内含写语句、`nextval` / `setval`
- Redis：`SET`、`SETEX`、`GETEX`、`DEL`、`UNLINK`、`HSET`、`LPUSH`、`EXPIRE`、`RENAME`、`RESTORE`、`MIGRATE`、`SWAPDB`、`BITFIELD`、`SORT ... STORE`、`EVAL` / `EVALSHA` / `FCALL`、`SCRIPT LOAD`、`CONFIG SET` / `CONFIG REWRITE`、`SAVE` / `BGSAVE` / `BGREWRITEAOF`、`CLIENT KILL`、`PUBLISH`、`FLUSHDB`、`FLUSHALL`
- MongoDB：`insert*`、`update*`、`delete*`、`findAndModify`、`create*`、`drop*`、`rename*`、`createIndex*`、`compact`、`convertToCapped`、带 `$out` / `$merge` 的 `aggregate`、带 `out` 的 `mapReduce`
- Elasticsearch：`_bulk`、`_update`、`_update_by_query`、`_delete_by_query`、`_reindex`、`_forcemerge`、`_flush`、`_snapshot` / `_restore`、`_close` / `_open`、增删 `_alias`；以及作用在文档、索引、`_mapping`、`_settings` 上的 `PUT` / `POST` / `DELETE`
- Neo4j：含 `CREATE`、`MERGE`、`SET`、`DELETE`、`REMOVE`、`FOREACH`、`LOAD CSV`、写入型 `CALL` 过程
- HBase：`put`、`delete`、`createTable`、`deleteTable`
- Milvus：`insert`、`delete`、`createCollection`、`dropCollection`、`createIndex`、`dropIndex`
- MQ：`createTopic`、`deleteTopic`、`createExchange`、`deleteExchange`、`createBinding`、`resetOffset`、`send`

补充：

- `peek` 算只读预览，但 RabbitMQ 用 `ack_requeue_true` 实现，会给消息打上 redelivered 标记，回复里要说明
- 分不清是读还是写时，按写操作处理

## 写操作流程

任何写操作都不得自动执行，包括用户事先说过「直接改」。

1. 只读预检：确认对象存在、当前结构、影响行数或影响范围
2. 按 [references/write-audit.md](references/write-audit.md) 的规范生成审计文件
3. 把审计文件路径和完整内容发给用户，写明影响范围与回滚方式，等用户明确确认
4. 用户确认后按审计文件内容原样执行，不改语句、不合并请求
5. 执行后跑核对语句，把结果追加到审计文件末尾

规则：

- 一次确认只对当次审计文件有效；要改语句就新建一份审计文件（同日加序号），原文件头部标记「已作废」并写明原因，不原地改
- 用户没确认前不得发送写请求，也不得用「先试试」的方式试探
- 涉及多个数据源或多份审计文件时逐份确认，不打包成一次确认
- 无 `WHERE` 的 `UPDATE` / `DELETE`、`DROP` / `TRUNCATE`、清空队列、删 Topic，除常规流程外还要单独列出受影响的行数或数据量
- 多条 DML 优先用 `transaction: true` 打包，失败整体回滚；注意 PostgreSQL 的 `CREATE INDEX CONCURRENTLY` 不能在事务块内执行，要单独提交
- 执行失败：把错误追加进审计文件，不要自行改写语句重试；要改语句走「新建审计文件」
- 核对不符：立即停止，禁止用补偿写入（再 `UPDATE` / `DELETE` 去「修」）掩盖问题，把实际现象报告给用户
- 会话中断后恢复：先看审计目录里没有「执行结果」块的文件，那代表待确认或执行状态不明的操作，先向用户确认再动

## 不可逆操作提醒

审计文件写完后，如果本次操作会覆盖或删除已有数据、且无法用语句还原，在等用户确认时明确提醒：

> 这是不可逆操作，执行后原有数据无法通过语句恢复，是否考虑先备份再执行？

属于这一类：`UPDATE` 覆盖旧值、`DELETE`、`TRUNCATE`、`DROP TABLE` / `DROP DATABASE`、删 collection 或索引、改列类型或缩短长度、`FLUSHDB` / `FLUSHALL`、批量 `DEL`、删 Topic。

`CONFIG GET`、`consumerProgress` 能取回原值的配置和位点，先记录原值写入审计文件再执行，不算不可逆，但要提示「已记录原值」。

提醒只说一次，用于提示风险，不代替用户判断；用户明确说不备份，就按原流程执行，不再反复劝。

## 审计文件规范

- 目录：默认放在用户当前工作目录下的 `db-post-audit/`，不存在时创建；用户指定路径时用用户的，会话内只确认一次
- 当前目录是 git 仓库时，先把 `db-post-audit/` 加进 `.gitignore` 或改用仓库外路径，避免业务数据入库
- 命名：`{YYYYMMDD}-{操作内容}.{后缀}`，如 `20261224-修改users表增加3个字段.sql`；同一天同名加序号
- 后缀：SQL `.sql`、MongoDB `.js`、Neo4j `.cypher`、Redis `.redis`、Elasticsearch `.http`、HBase / Milvus / MQ `.json`
- 内容模板见 [references/write-audit.md](references/write-audit.md)
- 状态判据：文件末尾没有「执行结果」块，表示待确认或未执行
- 敏感信息：不写 Token、密码、完整连接串；业务数据（手机号、身份证、金额、消息体等）用 `<已脱敏>` 占位，审计文件按敏感文件管理
- 涉及备份时只写备份位置，不写备份的数据内容

## 通用约束

- 超时：SQL 及其它数据源 `1000～300000` 毫秒，默认 `30000`；Redis `500～30000`，默认 `5000`；MQ `1000～60000`，默认 `10000`
- 行数：SQL `maxRows` 为 `1～10000`，默认 `500`；`data.truncated=true` 时缩小范围或分页，不要视为完整结果
- 写操作：按「写操作流程」生成审计文件并等用户确认，禁止自动执行；不可逆操作在确认时附带备份提醒
- 先只读后写入：排查阶段先用只读语句或元数据接口确认对象存在
- 大结果：优先聚合、限定时间范围或加 LIMIT，不要把全表拉回本地
- 敏感信息：Token、密码、完整连接串不得出现在日志、文件或回复中

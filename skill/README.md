# db-post Agent Skills

客户端 Agent 按数据源加载一个 Skill，不需要加载全部数据库文档。

| 数据源 | Skill |
|---|---|
| PostgreSQL、MySQL、SQLite、SQL Server、Oracle | [`db-post-sql`](db-post-sql/SKILL.md) |
| Redis | [`db-post-redis`](db-post-redis/SKILL.md) |
| MongoDB | [`db-post-mongodb`](db-post-mongodb/SKILL.md) |
| Neo4j | [`db-post-neo4j`](db-post-neo4j/SKILL.md) |
| Elasticsearch | [`db-post-elasticsearch`](db-post-elasticsearch/SKILL.md) |
| HBase | [`db-post-hbase`](db-post-hbase/SKILL.md) |
| Milvus | [`db-post-milvus`](db-post-milvus/SKILL.md) |
| Kafka、RabbitMQ、RocketMQ | [`db-post-mq`](db-post-mq/SKILL.md) |

## 使用方式

下载目标数据源对应的整个 Skill 目录，并安装到客户端 Agent 的 Skill 目录。

首次使用时，Skill 必须依次询问用户：

1. db-post 网关地址
2. 访问 Token
3. 目标数据库或消息队列的连接信息
4. 本次要执行的操作

已在当前会话中提供的信息可以复用，不要重复询问。Token 和数据库密码仅用于构造请求，不得写入 Skill、项目文件、对话回复或日志。

调用前先请求网关的 `GET /api/health`。所有业务请求携带 Bearer Token 和 `Content-Type: application/json`。成功响应为 `{ "ok": true, "data": ... }`；失败响应为 `{ "ok": false, "error": ... }`。Agent 必须同时检查 HTTP 状态和 `ok`。
# 本地依赖容器

约定：

- 一个数据库一个目录：`docker/<db>/`，多单词目录用连字符：`elastic-search`、`rabbit-mq`、`rocket-mq`、`sql-server`
- 一个 yml 是一个版本：`docker/<db>/<db>-<version>.yml`
- 镜像版本写精确 tag，不用 `latest` 或大版本浮动 tag
- 数据目录按版本隔离：`docker/<db>/data/<version>/`，已被 `.gitignore` 忽略
- 容器名带版本，例如 `dbx-postgres-19`；不同版本可共存，但需要改端口环境变量
- 端口与凭据均可通过环境变量覆盖，默认值见 `docker/.env.example`
- 自建镜像的构建文件放版本子目录，例如 `docker/hbase/3.0.1/`
- 不写 `restart: unless-stopped`，本地测试环境重启机器后不自动拉起

启动与停止：

```bash
docker compose -f docker/postgres/postgres-19.0.yml up -d
docker compose -f docker/postgres/postgres-19.0.yml down

# 多版本共存时改端口
DBX_PG_PORT=55432 docker compose -f docker/postgres/postgres-19.0.yml up -d

# 使用自定义端口与凭据
cp docker/.env.example docker/.env
docker compose --env-file docker/.env -f docker/postgres/postgres-19.0.yml up -d
```

## 当前版本

| 数据库 | 文件 | 镜像 |
|---|---|---|
| PostgreSQL | `postgres/postgres-19.0.yml` | `postgres:19.0` |
| MySQL | `mysql/mysql-8.4.13.1.yml` | `mysql:8.4.13.1` |
| MongoDB | `mongodb/mongodb-9.0.9.yml` | `mongo:9.0.9-resolute` |
| Redis | `redis/redis-8.12.2.yml` | `redis:8.12.2` |
| Neo4j | `neo4j/neo4j-2026.11.0.yml` | `neo4j:2026.11.0-community` |
| Elasticsearch | `elastic-search/elastic-search-9.6.0.yml` | `elasticsearch:9.6.0` |
| Kafka | `kafka/kafka-4.4.0.yml` | `apache/kafka:4.4.0` |
| RabbitMQ | `rabbit-mq/rabbit-mq-4.4.2.yml` | `rabbitmq:4.4.2-management` |
| Milvus | `milvus/milvus-3.0.8.yml` | `milvusdb/milvus:v3.0.8` + etcd 3.5.37 + minio 2024-12-18 |
| RocketMQ | `rocket-mq/rocket-mq-5.5.0.yml` | `apache/rocketmq:5.5.0` |
| SQL Server | `sql-server/sql-server-2025-CU11.yml` | `mcr.microsoft.com/mssql/server:2025-CU11-ubuntu-24.04` |
| HBase | `hbase/hbase-3.0.1.yml` | 自建镜像 `dbx/hbase:3.0.1`（本轮跳过构建） |
| Oracle | 不提供 | 镜像需 Oracle 账号，本地不做容器验证 |

## 已知限制

- **HBase**：Apache 不发布 Docker 镜像，社区镜像停留在 1.x/2.1。`hbase/hbase-3.0.1.yml` 与 `hbase/3.0.1/` 下的 Dockerfile、entrypoint、hbase-site.xml 是按 3.0.1 发行包自建的方案，本轮按需求跳过构建与验证。
- **初始化脚本**：PostgreSQL 与 MySQL 的 `init/` 按 `01-schema.sql`、`02-seed.sql` 排序执行，只在数据目录为空时生效；修改脚本后需清空对应 `data/<version>/` 再启动。
- **MongoDB**：官方只发布 `9.0.9-resolute` 这类带发行版后缀的 tag，没有裸 `9.0.9`。
- **RocketMQ**：源码 5.5.1 已发布，但官方镜像流水线未产出 5.5.1，最新镜像为 5.5.0。
- **SQL Server**：只有 amd64 镜像，Apple Silicon 依赖 Rosetta；Azure SQL Edge 已停止支持。
- **MinIO**：社区版 2025-10-23 起停发免费镜像，Milvus 使用官方配套的 `milvusdb/minio` 分支镜像。
- **Elasticsearch**：Linux 宿主机需 `vm.max_map_count=262144`；bind mount 数据目录在部分 Linux 环境需要调整权限。
- **Kafka**：4.x 已是主流（3.x EOL），但 `kafkajs` 2.x 对 4.x 的兼容性尚未通过集成测试确认。
- **Milvus**：etcd 官方 compose 锁 3.5.25，这里用同线最新 3.5.37。
- **PostgreSQL**：18 起 `PGDATA` 改为 `/var/lib/postgresql/<major>/docker`，挂载点是 `/var/lib/postgresql`。

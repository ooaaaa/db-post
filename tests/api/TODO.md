# 接口级集成测试

每个脚本独立可运行，自动启停 service（端口 13901）。容器未就绪时由 `run-all.sh` 自动跳过。

## 套件与依赖

| 脚本 | 依赖容器 | 镜像 | 状态 |
|---|---|---|---|
| test-auth.sh | 无 | — | 通过 |
| test-health.sh | 无 | — | 通过 |
| test-error.sh | 无 | — | 通过 |
| test-sqlite.sh | 无（临时文件） | — | 通过 |
| test-postgres.sh | `docker/postgres/postgres-19.0.yml` | `postgres:19.0` | 待新版本复跑 |
| test-mysql.sh | `docker/mysql/mysql-8.4.13.1.yml` | `mysql:8.4.13.1` | 待新版本复跑 |
| test-redis.sh | `docker/redis/redis-8.12.2.yml` | `redis:8.12.2` | 待新版本复跑 |
| test-mongodb.sh | `docker/mongodb/mongodb-9.0.9.yml` | `mongo:9.0.9-resolute` | 待新版本复跑 |
| test-neo4j.sh | `docker/neo4j/neo4j-2026.11.0.yml` | `neo4j:2026.11.0-community` | 待新版本复跑 |
| test-elasticsearch.sh | `docker/elastic-search/elastic-search-9.6.0.yml` | `elasticsearch:9.6.0` | 待验证 |
| test-kafka.sh | `docker/kafka/kafka-4.4.0.yml` | `apache/kafka:4.4.0` | 待验证 |
| test-rabbitmq.sh | `docker/rabbit-mq/rabbit-mq-4.4.2.yml` | `rabbitmq:4.4.2-management` | 待验证 |
| test-mssql.sh | `docker/sql-server/sql-server-2025-CU11.yml` | `mcr.microsoft.com/mssql/server:2025-CU11-ubuntu-24.04` | 待验证 |
| test-milvus.sh | `docker/milvus/milvus-3.0.8.yml` | `milvusdb/milvus:v3.0.8` + etcd 3.5.37 + minio | 待验证 |
| test-rocketmq.sh | `docker/rocket-mq/rocket-mq-5.5.0.yml` | `apache/rocketmq:5.5.0` | 待验证 |
| test-hbase.sh | `docker/hbase/hbase-3.0.1.yml` | 自建镜像，本轮跳过 | 跳过 |

## 用法

```bash
bash tests/api/run-all.sh          # 全部，按端口跳过未就绪套件
bash tests/api/test-postgres.sh    # 单个
```

如果 service 已在 13901 端口运行，脚本会自动复用，不会重复启动。

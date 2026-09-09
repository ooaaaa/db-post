# 集成测试

每个脚本独立可运行，自动启停 service。

## 已通过

| 脚本 | 用例数 | 依赖 |
|---|---|---|
| test-auth.sh | 4 | 无 |
| test-health.sh | 4 | 无 |
| test-error.sh | 10 | 无 |
| test-postgres.sh | 23 | docker/postgres |
| test-mysql.sh | 14 | docker/mysql |
| test-sqlite.sh | 21 | 无（临时文件） |
| test-redis.sh | 22 | docker/redis |

合计 98 用例，全部通过。

## 待验证

脚本已写好，需要拉取对应 Docker 镜像后运行。

| 脚本 | 镜像 | compose 路径 |
|---|---|---|
| test-mongodb.sh | mongo:7 | docker/mongodb |
| test-mssql.sh | mcr.microsoft.com/azure-sql-edge:latest | docker/mssql |
| test-neo4j.sh | neo4j:5-community | docker/neo4j |
| test-elasticsearch.sh | elasticsearch:8.17.0 | docker/elasticsearch |
| test-kafka.sh | apache/kafka:3.9.0 | docker/kafka |
| test-rabbitmq.sh | rabbitmq:4-management | docker/rabbitmq |
| test-hbase.sh | dajobe/hbase:latest (amd64, Rosetta) | docker/hbase |
| test-milvus.sh | milvusdb/milvus:v2.5.1 + etcd + minio | docker/milvus |
| test-rocketmq.sh | apache/rocketmq:5.3.1 | docker/rocketmq |

## 用法

```bash
bash scripts/test/test-postgres.sh
bash scripts/test/test-mysql.sh
bash scripts/test/test-sqlite.sh
bash scripts/test/test-redis.sh
```

如果 service 已在 13901 端口运行，脚本会自动复用，不会重复启动。

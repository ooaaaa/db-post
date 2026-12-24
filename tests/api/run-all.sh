#!/bin/bash
# 接口级集成测试统一入口
# 依赖未就绪的套件自动跳过；启动容器参考 docker/<db>/<db>-<version>.yml
set -uo pipefail

cd "$(dirname "$0")/../.."

FAILED=0

port_open() {
  bash -c "exec 3<>/dev/tcp/127.0.0.1/$1" 2>/dev/null
}

run_suite() {
  local script=$1
  local port=$2
  local name=$3

  if [ -n "$port" ] && ! port_open "$port"; then
    echo "SKIP $name (端口 $port 未就绪)"
    return
  fi

  echo "========================================"
  echo "RUN  $name"
  echo "========================================"
  if ! bash "tests/api/${script}.sh"; then
    FAILED=1
  fi
}

# 无外部依赖
run_suite test-auth "" auth
run_suite test-health "" health
run_suite test-error "" error
run_suite test-sqlite "" sqlite

# 依赖容器，未就绪自动跳过
run_suite test-postgres 5432 postgres
run_suite test-mysql 3306 mysql
run_suite test-redis 6379 redis
run_suite test-mongodb 27017 mongodb
run_suite test-neo4j 7687 neo4j
run_suite test-elasticsearch 9200 elasticsearch
run_suite test-kafka 9092 kafka
run_suite test-rabbitmq 15672 rabbitmq
run_suite test-mssql 1433 mssql
run_suite test-milvus 19530 milvus
run_suite test-rocketmq 9876 rocketmq
run_suite test-hbase 8080 hbase

echo ""
if [ "$FAILED" = "1" ]; then
  echo "存在失败套件"
  exit 1
fi
echo "全部可用套件通过"

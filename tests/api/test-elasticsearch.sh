#!/bin/bash
# Elasticsearch 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "Elasticsearch"

ES_CONN='{"url":"http://127.0.0.1:9200"}'

# 集群健康
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"GET\",\"path\":\"/_cluster/health\"}")
assert_ok "$resp" "集群健康检查"

# 创建索引
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"PUT\",\"path\":\"/dbx-test-idx\"}")
assert_ok "$resp" "创建索引"

# 写入文档
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"POST\",\"path\":\"/dbx-test-idx/_doc/1\",\"body\":{\"title\":\"hello\",\"content\":\"world\"}}")
assert_ok "$resp" "写入文档"

# 刷新索引
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"POST\",\"path\":\"/dbx-test-idx/_refresh\"}")
assert_ok "$resp" "刷新索引"

# 搜索
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"POST\",\"path\":\"/dbx-test-idx/_search\",\"body\":{\"query\":{\"match_all\":{}}}}")
assert_ok "$resp" "搜索文档"

# 获取 mapping
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"GET\",\"path\":\"/dbx-test-idx/_mapping\"}")
assert_ok "$resp" "获取 mapping"

# 删除索引（清理）
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"DELETE\",\"path\":\"/dbx-test-idx\"}")
assert_ok "$resp" "删除索引清理"

# 查询不存在的索引
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"GET\",\"path\":\"/no-such-index/_search\"}")
assert_fail "$resp" "不存在的索引返回失败"
assert_eq "$resp" '.error.code' 'QUERY_ERROR' "错误码 QUERY_ERROR"

# 参数校验：缺 path
resp=$(http_post "/api/elasticsearch/request" "{\"connection\":$ES_CONN,\"method\":\"GET\"}")
assert_fail "$resp" "缺 path 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

print_summary
exit $?

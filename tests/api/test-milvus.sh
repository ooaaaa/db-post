#!/bin/bash
# Milvus 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "Milvus"

MV_CONN='{"address":"127.0.0.1:19530"}'

# listDatabases
resp=$(http_post "/api/milvus/action" "{\"connection\":$MV_CONN,\"action\":\"listDatabases\"}")
assert_ok "$resp" "listDatabases"

# listCollections
resp=$(http_post "/api/milvus/action" "{\"connection\":$MV_CONN,\"action\":\"listCollections\"}")
assert_ok "$resp" "listCollections"

# 创建 Collection
CREATE_BODY=$(cat <<'ENDJSON'
{
  "connection": {"address":"127.0.0.1:19530"},
  "action": "createCollection",
  "params": {
    "collection": "dbx_test_col",
    "fields": [
      {"name":"id","data_type":"Int64","is_primary_key":true,"autoID":true},
      {"name":"title","data_type":"VarChar","max_length":256},
      {"name":"vec","data_type":"FloatVector","dim":4}
    ]
  }
}
ENDJSON
)
resp=$(echo "$CREATE_BODY" | curl -s -X POST "${BASE_URL}/api/milvus/action" \
  -H "Authorization: Bearer ${DBX_TOKEN}" \
  -H "Content-Type: application/json" \
  -d @-)
assert_ok "$resp" "createCollection"

# describeCollection
resp=$(http_post "/api/milvus/action" "{\"connection\":$MV_CONN,\"action\":\"describeCollection\",\"params\":{\"collection\":\"dbx_test_col\"}}")
assert_ok "$resp" "describeCollection"

# insert
INSERT_BODY=$(cat <<'ENDJSON'
{
  "connection": {"address":"127.0.0.1:19530"},
  "action": "insert",
  "params": {
    "collection": "dbx_test_col",
    "data": [
      {"title":"doc1","vec":[0.1,0.2,0.3,0.4]},
      {"title":"doc2","vec":[0.5,0.6,0.7,0.8]}
    ]
  }
}
ENDJSON
)
resp=$(echo "$INSERT_BODY" | curl -s -X POST "${BASE_URL}/api/milvus/action" \
  -H "Authorization: Bearer ${DBX_TOKEN}" \
  -H "Content-Type: application/json" \
  -d @-)
assert_ok "$resp" "insert"

sleep 2

# query
resp=$(http_post "/api/milvus/action" "{\"connection\":$MV_CONN,\"action\":\"query\",\"params\":{\"collection\":\"dbx_test_col\",\"filter\":\"id > 0\",\"outputFields\":[\"title\"],\"limit\":10}}")
assert_ok "$resp" "query"

# search
SEARCH_BODY=$(cat <<'ENDJSON'
{
  "connection": {"address":"127.0.0.1:19530"},
  "action": "search",
  "params": {
    "collection": "dbx_test_col",
    "vector": [0.1, 0.2, 0.3, 0.4],
    "topK": 5,
    "outputFields": ["title"]
  }
}
ENDJSON
)
resp=$(echo "$SEARCH_BODY" | curl -s -X POST "${BASE_URL}/api/milvus/action" \
  -H "Authorization: Bearer ${DBX_TOKEN}" \
  -H "Content-Type: application/json" \
  -d @-)
assert_ok "$resp" "search"

# dropCollection
resp=$(http_post "/api/milvus/action" "{\"connection\":$MV_CONN,\"action\":\"dropCollection\",\"params\":{\"collection\":\"dbx_test_col\"}}")
assert_ok "$resp" "dropCollection 清理"

# 参数校验
resp=$(http_post "/api/milvus/action" "{\"connection\":$MV_CONN}")
assert_fail "$resp" "缺 action 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 不支持的 action
resp=$(http_post "/api/milvus/action" "{\"connection\":$MV_CONN,\"action\":\"reindex\"}")
assert_fail "$resp" "不支持的 action"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

print_summary
exit $?

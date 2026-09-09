#!/bin/bash
# MongoDB 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "MongoDB"

MG_CONN='{"url":"mongodb://127.0.0.1:27017","database":"dbx_test"}'

# ping
resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN,\"command\":{\"ping\":1}}")
assert_ok "$resp" "ping"

# 清理 + 插入
resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN,\"command\":{\"delete\":\"test_col\",\"deletes\":[{\"q\":{},\"limit\":0}]}}")

resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN,\"command\":{\"insert\":\"test_col\",\"documents\":[{\"name\":\"alice\",\"age\":25},{\"name\":\"bob\",\"age\":30}]}}")
assert_ok "$resp" "insert 2 条文档"

# find
resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN,\"command\":{\"find\":\"test_col\",\"filter\":{},\"limit\":10}}")
assert_ok "$resp" "find 查询"

# find 带条件
resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN,\"command\":{\"find\":\"test_col\",\"filter\":{\"name\":\"alice\"},\"limit\":10}}")
assert_ok "$resp" "find 带条件"

# count
resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN,\"command\":{\"count\":\"test_col\"}}")
assert_ok "$resp" "count"

# listCollections
resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN,\"command\":{\"listCollections\":1}}")
assert_ok "$resp" "listCollections"

# 清理
resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN,\"command\":{\"drop\":\"test_col\"}}")
assert_ok "$resp" "drop 集合清理"

# 参数校验：缺 command
resp=$(http_post "/api/mongodb/command" "{\"connection\":$MG_CONN}")
assert_fail "$resp" "缺 command 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 错误连接
resp=$(http_post "/api/mongodb/command" '{"connection":{"url":"mongodb://127.0.0.1:27018","database":"x"},"command":{"ping":1}}')
assert_fail "$resp" "错误连接返回失败"

print_summary
exit $?

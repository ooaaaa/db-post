#!/bin/bash
# 通用错误码测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "Error Handling"

# 不支持的 SQL 数据库类型
resp=$(http_post "/api/sql/clickhouse" '{"connection":{"host":"x"},"sql":"SELECT 1"}')
assert_fail "$resp" "不支持的 dbType 返回失败"
assert_eq "$resp" '.error.code' 'UNSUPPORTED_TYPE' "错误码 UNSUPPORTED_TYPE"

# 空 body
resp=$(curl -s -X POST "${BASE_URL}/api/sql/postgres" \
  -H "Authorization: Bearer ${DBX_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '')
assert_fail "$resp" "空 body 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 非 JSON body
resp=$(curl -s -X POST "${BASE_URL}/api/sql/postgres" \
  -H "Authorization: Bearer ${DBX_TOKEN}" \
  -H "Content-Type: application/json" \
  -d 'not json')
assert_fail "$resp" "非 JSON body 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 缺 sql 字段
PG_CONN='{"host":"127.0.0.1","port":5432,"database":"postgres","user":"postgres","password":"postgres"}'
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN}")
assert_fail "$resp" "缺 sql 字段返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 缺 connection 字段
resp=$(http_post "/api/sql/postgres" '{"sql":"SELECT 1"}')
assert_fail "$resp" "缺 connection 字段返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

print_summary
exit $?

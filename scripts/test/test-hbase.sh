#!/bin/bash
# HBase 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "HBase"

HB_CONN='{"restUrl":"http://127.0.0.1:8080"}'

# 集群状态
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"clusterStatus\"}")
assert_ok "$resp" "clusterStatus"

# listTables
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"listTables\"}")
assert_ok "$resp" "listTables"

# 创建测试表
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"createTable\",\"params\":{\"table\":\"dbx_test\",\"columnFamilies\":[{\"name\":\"cf\"}]}}")
assert_ok "$resp" "createTable"

# put 数据
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"put\",\"params\":{\"table\":\"dbx_test\",\"rowKey\":\"row1\",\"cells\":[{\"column\":\"cf:name\",\"value\":\"alice\"},{\"column\":\"cf:age\",\"value\":\"25\"}]}}")
assert_ok "$resp" "put"

# get
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"get\",\"params\":{\"table\":\"dbx_test\",\"rowKey\":\"row1\"}}")
assert_ok "$resp" "get"

# scan
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"scan\",\"params\":{\"table\":\"dbx_test\",\"limit\":10}}")
assert_ok "$resp" "scan"

# delete 行
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"delete\",\"params\":{\"table\":\"dbx_test\",\"rowKey\":\"row1\"}}")
assert_ok "$resp" "delete"

# 删除测试表
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"deleteTable\",\"params\":{\"table\":\"dbx_test\"}}")
assert_ok "$resp" "deleteTable"

# 参数校验
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN}")
assert_fail "$resp" "缺 action 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 不支持的 action
resp=$(http_post "/api/hbase/action" "{\"connection\":$HB_CONN,\"action\":\"dropAll\"}")
assert_fail "$resp" "不支持的 action"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

print_summary
exit $?

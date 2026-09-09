#!/bin/bash
# 健康检查测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "Health"

resp=$(http_get "/api/health")
assert_ok "$resp" "GET /api/health 返回 ok"
assert_eq "$resp" '.version' '0.2.0' "版本号 0.2.0"
assert_eq "$resp" '.name' 'db-post' "服务名 db-post"
assert_eq "$resp" '.supportedTypes.sql | length > 0' 'true' "sql 类型非空"

print_summary
exit $?

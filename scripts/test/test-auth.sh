#!/bin/bash
# 鉴权测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "Auth"

DUMMY_BODY='{"connection":{"host":"127.0.0.1"},"sql":"SELECT 1"}'

# 无 Token
resp=$(http_post_noauth "/api/sql/postgres" "$DUMMY_BODY")
assert_eq "$resp" '.error.code' 'UNAUTHORIZED' "无 Token 返回 UNAUTHORIZED"

# 错误 Token
resp=$(http_post_badauth "/api/sql/postgres" "$DUMMY_BODY")
assert_eq "$resp" '.error.code' 'UNAUTHORIZED' "错误 Token 返回 UNAUTHORIZED"

# 正确 Token（即使连接参数不全，也不应返回 401）
resp=$(http_post "/api/sql/postgres" '{"connection":{"host":"x"},"sql":"SELECT 1"}')
code=$(echo "$resp" | jq -r '.error.code // "none"')
if [[ "$code" != "UNAUTHORIZED" ]]; then
  echo -e "  ${GREEN}PASS${NC} 正确 Token 通过鉴权"
  PASS_COUNT=$((PASS_COUNT + 1))
else
  echo -e "  ${RED}FAIL${NC} 正确 Token 仍返回 UNAUTHORIZED"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

# 健康检查不需要 Token
resp=$(http_get "/api/health")
assert_ok "$resp" "健康检查无需 Token"

print_summary
exit $?

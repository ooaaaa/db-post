#!/bin/bash
# 测试工具函数库

# 颜色
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
CYAN='\033[0;36m'
NC='\033[0m'

# 计数器
PASS_COUNT=0
FAIL_COUNT=0
SKIP_COUNT=0
CURRENT_SUITE=""

# 配置
SERVICE_PORT="${SERVICE_PORT:-13901}"
DBX_TOKEN="${DBX_TOKEN:-test-token}"
BASE_URL="http://localhost:${SERVICE_PORT}"

# --- 请求函数 ---

# 带 Token 的 POST
http_post() {
  local path=$1
  local body=$2
  curl -s -X POST "${BASE_URL}${path}" \
    -H "Authorization: Bearer ${DBX_TOKEN}" \
    -H "Content-Type: application/json" \
    -d "$body"
}

# 从文件读 body 的 POST（处理单引号等特殊字符）
http_post_file() {
  local path=$1
  local file=$2
  curl -s -X POST "${BASE_URL}${path}" \
    -H "Authorization: Bearer ${DBX_TOKEN}" \
    -H "Content-Type: application/json" \
    -d @"$file"
}

# 不带 Token 的 POST
http_post_noauth() {
  local path=$1
  local body=$2
  curl -s -X POST "${BASE_URL}${path}" \
    -H "Content-Type: application/json" \
    -d "$body"
}

# 带错误 Token 的 POST
http_post_badauth() {
  local path=$1
  local body=$2
  curl -s -X POST "${BASE_URL}${path}" \
    -H "Authorization: Bearer wrong-token" \
    -H "Content-Type: application/json" \
    -d "$body"
}

# GET
http_get() {
  local path=$1
  curl -s "${BASE_URL}${path}"
}

# --- 断言函数 ---

# 断言 .ok == true
assert_ok() {
  local resp=$1
  local label=$2
  local ok
  ok=$(echo "$resp" | jq -r '.ok')
  if [[ "$ok" == "true" ]]; then
    echo -e "  ${GREEN}PASS${NC} $label"
    PASS_COUNT=$((PASS_COUNT + 1))
    return 0
  else
    echo -e "  ${RED}FAIL${NC} $label"
    echo -e "       期望 ok=true，实际: $(echo "$resp" | jq -c '.error // .')"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    return 1
  fi
}

# 断言 .ok == false
assert_fail() {
  local resp=$1
  local label=$2
  local ok
  ok=$(echo "$resp" | jq -r '.ok')
  if [[ "$ok" == "false" ]]; then
    echo -e "  ${GREEN}PASS${NC} $label"
    PASS_COUNT=$((PASS_COUNT + 1))
    return 0
  else
    echo -e "  ${RED}FAIL${NC} $label"
    echo -e "       期望 ok=false，实际: $(echo "$resp" | jq -c '.')"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    return 1
  fi
}

# 断言 jq 表达式结果等于期望值
assert_eq() {
  local resp=$1
  local jq_expr=$2
  local expected=$3
  local label=$4
  local actual
  actual=$(echo "$resp" | jq -r "$jq_expr")
  if [[ "$actual" == "$expected" ]]; then
    echo -e "  ${GREEN}PASS${NC} $label"
    PASS_COUNT=$((PASS_COUNT + 1))
    return 0
  else
    echo -e "  ${RED}FAIL${NC} $label"
    echo -e "       jq '$jq_expr' 期望='$expected'，实际='$actual'"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    return 1
  fi
}

# 断言 jq 表达式结果 > 0
assert_gt0() {
  local resp=$1
  local jq_expr=$2
  local label=$3
  local actual
  actual=$(echo "$resp" | jq -r "$jq_expr")
  if [[ "$actual" =~ ^[0-9]+$ ]] && [[ "$actual" -gt 0 ]]; then
    echo -e "  ${GREEN}PASS${NC} $label"
    PASS_COUNT=$((PASS_COUNT + 1))
    return 0
  else
    echo -e "  ${RED}FAIL${NC} $label"
    echo -e "       jq '$jq_expr' 期望>0，实际='$actual'"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    return 1
  fi
}

# 断言 HTTP 状态码
assert_http_status() {
  local path=$1
  local body=$2
  local expected_status=$3
  local label=$4
  local auth_header=$5
  local status
  if [[ -z "$auth_header" ]]; then
    status=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}${path}" \
      -H "Authorization: Bearer ${DBX_TOKEN}" \
      -H "Content-Type: application/json" \
      -d "$body")
  else
    status=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}${path}" \
      -H "Authorization: $auth_header" \
      -H "Content-Type: application/json" \
      -d "$body")
  fi
  if [[ "$status" == "$expected_status" ]]; then
    echo -e "  ${GREEN}PASS${NC} $label (HTTP $status)"
    PASS_COUNT=$((PASS_COUNT + 1))
    return 0
  else
    echo -e "  ${RED}FAIL${NC} $label"
    echo -e "       期望 HTTP $expected_status，实际 HTTP $status"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    return 1
  fi
}

# 断言 jq 表达式结果包含某子串
assert_contains() {
  local resp=$1
  local jq_expr=$2
  local substring=$3
  local label=$4
  local actual
  actual=$(echo "$resp" | jq -r "$jq_expr")
  if echo "$actual" | grep -qi "$substring"; then
    echo -e "  ${GREEN}PASS${NC} $label"
    PASS_COUNT=$((PASS_COUNT + 1))
    return 0
  else
    echo -e "  ${RED}FAIL${NC} $label"
    echo -e "       jq '$jq_expr' 期望包含'$substring'，实际='$actual'"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    return 1
  fi
}

# 跳过测试
skip() {
  local label=$1
  local reason=$2
  echo -e "  ${YELLOW}SKIP${NC} $label — $reason"
  SKIP_COUNT=$((SKIP_COUNT + 1))
}

# --- 测试套件管理 ---

suite() {
  CURRENT_SUITE=$1
  echo ""
  echo -e "${CYAN}[$CURRENT_SUITE]${NC}"
}

# 打印汇总
print_summary() {
  local total=$((PASS_COUNT + FAIL_COUNT + SKIP_COUNT))
  echo ""
  echo "========================================"
  echo -e "  总计: $total  ${GREEN}通过: $PASS_COUNT${NC}  ${RED}失败: $FAIL_COUNT${NC}  ${YELLOW}跳过: $SKIP_COUNT${NC}"
  echo "========================================"
  if [[ $FAIL_COUNT -gt 0 ]]; then
    return 1
  fi
  return 0
}

# --- Service 生命周期 ---

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SERVICE_PID=""

start_service() {
  # 如果 service 已在运行就跳过
  if curl -sf "http://localhost:${SERVICE_PORT}/api/health" >/dev/null 2>&1; then
    echo "service 已在运行 (PORT=$SERVICE_PORT)"
    return 0
  fi

  echo "启动 service (PORT=$SERVICE_PORT)..."
  DBX_TOKEN="$DBX_TOKEN" PORT="$SERVICE_PORT" DBX_TUNNEL=0 \
    "$PROJECT_DIR/service/node_modules/.bin/tsx" "$PROJECT_DIR/service/src/index.ts" &
  SERVICE_PID=$!

  local waited=0
  while ! curl -sf "http://localhost:${SERVICE_PORT}/api/health" >/dev/null 2>&1; do
    sleep 1; waited=$((waited+1))
    if [ $waited -ge 15 ]; then
      echo "service 启动超时"
      kill $SERVICE_PID 2>/dev/null
      exit 1
    fi
  done
  echo "service 就绪 (PID=$SERVICE_PID, ${waited}s)"
}

stop_service() {
  if [ -n "$SERVICE_PID" ]; then
    kill $SERVICE_PID 2>/dev/null
    wait $SERVICE_PID 2>/dev/null || true
    echo "service 已停止"
  fi
}

# 初始化：启动 service + 注册退出清理
boot() {
  start_service
  trap 'stop_service' EXIT
}

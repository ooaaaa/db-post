#!/bin/bash
# SQLite 驱动边界测试
# 覆盖: RETURNING、BLOB、BigInt、ATTACH、并发写入、类型转换
#
# 用法: bash tests/local/test-sqlite-edge.sh
set -u

cd "$(dirname "$0")/../.."
ROOT=$(pwd)

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); printf "  [PASS] %s\n" "$1"; }
fail() { FAIL=$((FAIL + 1)); printf "  [FAIL] %s\n" "$1"; }
section() { printf "\n=== %s ===\n" "$1"; }

TEST_PORT=13902
DB=/tmp/dbx-edge-test.db
TOKEN=edgetest
API="http://localhost:${TEST_PORT}/api/sql/sqlite"

rm -f "$DB"

# 依赖桥接：dist/ 在根目录，依赖在 service/node_modules
if [ ! -e "${ROOT}/node_modules" ] && [ -d "${ROOT}/service/node_modules" ]; then
  ln -s service/node_modules "${ROOT}/node_modules"
  CREATED_SYMLINK=1
fi

DBX_TOKEN=$TOKEN DBX_TUNNEL=0 PORT=$TEST_PORT node "${ROOT}/dist/index.js" >/tmp/dbx-edge.log 2>&1 &
SERVER_PID=$!

for i in $(seq 1 15); do
  curl -fsS "http://localhost:${TEST_PORT}/api/health" >/dev/null 2>&1 && break
  sleep 1
done

cleanup() {
  kill $SERVER_PID 2>/dev/null
  wait $SERVER_PID 2>/dev/null || true
  rm -f "$DB" "${DB}-journal" "${DB}-wal" "${DB}-shm"
  [ "${CREATED_SYMLINK:-0}" = "1" ] && rm -f "${ROOT}/node_modules"
}
trap cleanup EXIT

# 发送 SQL，$1=sql，其余参数原样附加到 JSON
run_sql() {
  curl -s -X POST "$API" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "$1"
}

# ============================================================
section "1. 建表"
# ============================================================
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"CREATE TABLE t(id INTEGER PRIMARY KEY, name TEXT, big INTEGER, raw BLOB)\"}")
echo "$RESP" | grep -q '"ok":true' && pass "CREATE TABLE" || fail "CREATE TABLE: $RESP"

# ============================================================
section "2. INSERT ... RETURNING"
# ============================================================
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"INSERT INTO t(name) VALUES('alpha') RETURNING id, name\"}")
if echo "$RESP" | grep -q '"alpha"'; then
  pass "INSERT ... RETURNING 返回数据行"
else
  fail "INSERT ... RETURNING 丢失返回行: $RESP"
fi

# ============================================================
section "3. UPDATE ... RETURNING"
# ============================================================
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"UPDATE t SET name='beta' WHERE id=1 RETURNING id, name\"}")
if echo "$RESP" | grep -q '"beta"'; then
  pass "UPDATE ... RETURNING 返回数据行"
else
  fail "UPDATE ... RETURNING 丢失返回行: $RESP"
fi

# ============================================================
section "4. DELETE ... RETURNING"
# ============================================================
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"DELETE FROM t WHERE id=1 RETURNING id, name\"}")
if echo "$RESP" | grep -q '"beta"'; then
  pass "DELETE ... RETURNING 返回数据行"
else
  fail "DELETE ... RETURNING 丢失返回行: $RESP"
fi

# ============================================================
section "5. 大整数（超出 JS 安全范围）"
# ============================================================
# 9007199254740993 = MAX_SAFE_INTEGER + 2
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"INSERT INTO t(name, big) VALUES('bignum', 9007199254740993)\"}")
echo "$RESP" | grep -q '"ok":true' && pass "写入大整数" || fail "写入大整数: $RESP"

RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"SELECT big FROM t WHERE name='bignum'\"}")
if echo "$RESP" | grep -q '"ok":true' && echo "$RESP" | grep -q '9007199254740993'; then
  pass "读取大整数保留精度"
else
  fail "读取大整数: $RESP"
fi

# 安全范围内的整数应保持数字类型
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"SELECT 42 AS small\"}")
if echo "$RESP" | grep -q '"small":42'; then
  pass "安全范围整数保持数字类型"
else
  fail "安全范围整数类型异常: $RESP"
fi

# ============================================================
section "6. BLOB 二进制列"
# ============================================================
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"INSERT INTO t(name, raw) VALUES('blobrow', x'010203FF')\"}")
echo "$RESP" | grep -q '"ok":true' && pass "写入 BLOB" || fail "写入 BLOB: $RESP"

RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"SELECT raw FROM t WHERE name='blobrow'\"}")
if echo "$RESP" | grep -q '"ok":true' && echo "$RESP" | grep -q 'base64'; then
  pass "读取 BLOB 序列化为 base64"
else
  fail "读取 BLOB: $RESP"
fi

# ============================================================
section "7. NULL 与浮点"
# ============================================================
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"SELECT NULL AS n, 3.14 AS f, 'txt' AS s\"}")
if echo "$RESP" | grep -q '"n":null' && echo "$RESP" | grep -q '"f":3.14'; then
  pass "NULL / REAL / TEXT 类型转换"
else
  fail "类型转换: $RESP"
fi

# ============================================================
section "8. ATTACH DATABASE"
# ============================================================
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"ATTACH DATABASE ':memory:' AS aux\"}")
if echo "$RESP" | grep -q '"ok":true'; then
  pass "ATTACH DATABASE"
else
  fail "ATTACH DATABASE: $RESP"
fi

# ============================================================
section "9. VALUES 语句"
# ============================================================
RESP=$(run_sql "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"VALUES(1,'a'),(2,'b')\"}")
if echo "$RESP" | grep -q '"ok":true' && echo "$RESP" | grep -q '"rows"'; then
  pass "VALUES 返回结果集"
else
  fail "VALUES: $RESP"
fi

# ============================================================
section "10. 并发写入同一文件"
# ============================================================
# 用 Node.js 发起并发请求，避免 shell 引号转义与后台进程干扰
CONC=$(node "${ROOT}/tests/local/concurrent-write.mjs" "http://localhost:${TEST_PORT}" "$TOKEN" "$DB" 10)
echo "  $CONC"
CONCURRENT_OK=$(echo "$CONC" | sed -n 's/.*"ok":\([0-9]*\).*/\1/p')

if [ "${CONCURRENT_OK:-0}" -ge 8 ]; then
  pass "并发写入 10 次成功 ${CONCURRENT_OK} 次"
else
  fail "并发写入成功率过低: $CONC"
fi

# ============================================================
section "11. 旧路由兼容性"
# ============================================================
RESP=$(curl -s -X POST "http://localhost:${TEST_PORT}/api/sqlite/sql" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"connection\":{\"path\":\"$DB\"},\"sql\":\"SELECT 1 AS v\"}")
if echo "$RESP" | grep -q '"v":1'; then
  pass "旧路由 /api/{dbType}/sql 兼容"
else
  fail "旧路由不兼容: $RESP"
fi

# ============================================================
section "12. 请求体校验"
# ============================================================
# 缺少 sql 字段
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"connection\":{\"path\":\"$DB\"}}")
if [ "$CODE" = "400" ]; then
  pass "缺少 sql 字段返回 400"
else
  fail "缺少 sql 字段预期 400，实际 $CODE"
fi

# 缺少 connection 字段
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"sql":"SELECT 1"}')
if [ "$CODE" = "400" ]; then
  pass "缺少 connection 字段返回 400"
else
  fail "缺少 connection 字段预期 400，实际 $CODE"
fi

# 非法 JSON
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{invalid json')
if [ "$CODE" = "400" ]; then
  pass "非法 JSON 返回 400"
else
  fail "非法 JSON 预期 400，实际 $CODE"
fi

# 不支持的 dbType
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://localhost:${TEST_PORT}/api/sql/nosuchdb" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"connection":{},"sql":"SELECT 1"}')
if [ "$CODE" = "400" ] || [ "$CODE" = "404" ]; then
  pass "未知 dbType 返回 $CODE"
else
  fail "未知 dbType 预期 400/404，实际 $CODE"
fi

# ============================================================
section "13. ping 接口"
# ============================================================
RESP=$(curl -s -X POST "http://localhost:${TEST_PORT}/api/ping" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"dbType\":\"sqlite\",\"connection\":{\"path\":\"$DB\"}}")
if echo "$RESP" | grep -q '"ok":true'; then
  pass "ping SQLite 连接"
else
  fail "ping 失败: $RESP"
fi

# ============================================================
echo ""
echo "========================================="
printf "  通过: %d  失败: %d\n" "$PASS" "$FAIL"
echo "========================================="
[ "$FAIL" -gt 0 ] && exit 1 || exit 0

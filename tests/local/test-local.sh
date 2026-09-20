#!/bin/bash
# 本机测试脚本（macOS / 已有 Node.js 22+ 环境）
# 用法: bash tests/local/test-local.sh
#
# 验证项目：
# - TypeScript 编译
# - ESM import 路径完整性
# - node:sqlite 驱动在本机可用
# - 服务启动 + API 功能验证
set -e

cd "$(dirname "$0")/../.."
ROOT=$(pwd)

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); printf "  [PASS] %s\n" "$1"; }
fail() { FAIL=$((FAIL + 1)); printf "  [FAIL] %s\n" "$1"; }
section() { printf "\n=== %s ===\n" "$1"; }

# ============================================================
section "1. 环境检查"
# ============================================================
NODE_VER=$(node --version)
NODE_MAJOR=$(echo "$NODE_VER" | sed 's/^v//' | cut -d. -f1)
if [ "$NODE_MAJOR" -ge 22 ]; then
  pass "Node.js $NODE_VER"
else
  fail "Node.js >= 22 required, got $NODE_VER"
  exit 1
fi

# ============================================================
section "2. 编译"
# ============================================================
cd service
pnpm build 2>&1
if [ $? -eq 0 ]; then
  pass "TypeScript 编译成功"
else
  fail "TypeScript 编译失败"
  exit 1
fi
cd "$ROOT"

# ============================================================
section "3. ESM import 路径检查"
# ============================================================
# 检查 dist/ 中所有相对 import 都带 .js 后缀
BAD_IMPORTS=$(grep -rn "from '\.\." dist/ --include='*.js' | grep -v "\.js'" || true)
BAD_IMPORTS2=$(grep -rn "from '\./" dist/ --include='*.js' | grep -v "\.js'" || true)
if [ -z "$BAD_IMPORTS" ] && [ -z "$BAD_IMPORTS2" ]; then
  pass "所有相对 import 都带 .js 后缀"
else
  fail "发现缺少 .js 后缀的 import:"
  echo "$BAD_IMPORTS"
  echo "$BAD_IMPORTS2"
fi

# ============================================================
section "4. node:sqlite 可用性"
# ============================================================
SQLITE_TEST=$(node --no-warnings -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE t(id INTEGER, name TEXT)');
db.prepare(\"INSERT INTO t VALUES(1,'ok')\").run();
const row = db.prepare('SELECT * FROM t').get();
console.log(JSON.stringify(row));
db.close();
" 2>&1)
if echo "$SQLITE_TEST" | grep -q '"ok"'; then
  pass "node:sqlite 内存库可用"
else
  fail "node:sqlite: $SQLITE_TEST"
fi

# ============================================================
section "5. 启动服务"
# ============================================================
# 使用随机端口避免冲突
TEST_PORT=13901
# 本地开发环境 dist/ 在根目录，依赖在 service/node_modules
# ESM 从 dist/index.js 物理路径向上找 node_modules，需要 symlink
if [ ! -e "${ROOT}/node_modules" ] && [ -d "${ROOT}/service/node_modules" ]; then
  ln -s service/node_modules "${ROOT}/node_modules"
  CREATED_SYMLINK=1
fi

DBX_TOKEN=localtest DBX_TUNNEL=0 PORT=$TEST_PORT node "${ROOT}/dist/index.js" &
SERVER_PID=$!

READY=0
for i in $(seq 1 10); do
  if curl -fsS "http://localhost:${TEST_PORT}/api/health" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done

if [ "$READY" = "1" ]; then
  pass "服务已启动 (port $TEST_PORT)"
else
  fail "服务未能启动"
  kill $SERVER_PID 2>/dev/null
  exit 1
fi

# ============================================================
section "6. 健康检查"
# ============================================================
HEALTH=$(curl -fsS "http://localhost:${TEST_PORT}/api/health")
for drv in postgres mysql mssql sqlite oracle; do
  if echo "$HEALTH" | grep -q "\"$drv\""; then
    pass "驱动: $drv"
  else
    fail "驱动未加载: $drv"
  fi
done

# ============================================================
section "7. SQLite CRUD"
# ============================================================
API="http://localhost:${TEST_PORT}/api/sql/sqlite"
HDR='-H "Authorization: Bearer localtest" -H "Content-Type: application/json"'

RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer localtest" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/dbx-local-test.db"},"sql":"CREATE TABLE IF NOT EXISTS t(id INTEGER PRIMARY KEY, name TEXT)"}')
echo "$RESP" | grep -q '"ok":true' && pass "CREATE" || fail "CREATE: $RESP"

RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer localtest" -H "Content-Type: application/json" \
  -d "{\"connection\":{\"path\":\"/tmp/dbx-local-test.db\"},\"sql\":\"INSERT INTO t VALUES(1,'a'),(2,'b')\"}")
echo "$RESP" | grep -q '"rowCount":2' && pass "INSERT" || fail "INSERT: $RESP"

RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer localtest" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/dbx-local-test.db"},"sql":"SELECT * FROM t ORDER BY id"}')
echo "$RESP" | grep -q '"a"' && pass "SELECT" || fail "SELECT: $RESP"

# ============================================================
section "8. 清理"
# ============================================================
kill $SERVER_PID 2>/dev/null
wait $SERVER_PID 2>/dev/null || true
rm -f /tmp/dbx-local-test.db
# 清理 symlink
if [ "${CREATED_SYMLINK:-0}" = "1" ]; then
  rm -f "${ROOT}/node_modules"
fi
pass "清理完成"

# ============================================================
echo ""
echo "========================================="
printf "  通过: %d  失败: %d\n" "$PASS" "$FAIL"
echo "========================================="
[ "$FAIL" -gt 0 ] && exit 1 || exit 0

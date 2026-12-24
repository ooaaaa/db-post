#!/bin/sh
# 安装 + 启动 + 功能验证测试脚本
# 在各发行版容器内执行，验证 install.sh 全流程
set -e

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); printf "  [PASS] %s\n" "$1"; }
fail() { FAIL=$((FAIL + 1)); printf "  [FAIL] %s\n" "$1"; }
section() { printf "\n=== %s ===\n" "$1"; }

# ============================================================
section "1. 安装 db-post"
# ============================================================
# 安装测试自行控制启动与端口，关闭脚本的自动启动
DBX_AUTOSTART=0 sh /workspace/install.sh

# ============================================================
section "2. 安装测试工具"
# ============================================================
# 确保有 curl（部分最小镜像不带）
if ! command -v curl >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -qq && apt-get install -y -qq curl >/dev/null 2>&1
  elif command -v apk >/dev/null 2>&1; then
    apk add --no-cache curl >/dev/null 2>&1
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y -q curl >/dev/null 2>&1
  elif command -v yum >/dev/null 2>&1; then
    yum install -y -q curl >/dev/null 2>&1
  fi
fi

# ============================================================
section "3. 验证安装结果"
# ============================================================
# 加载 env.sh（DBX 自带 Node.js 时需要）
if [ -f "${DBX_HOME:-$HOME/.dbx}/env.sh" ]; then
  . "${DBX_HOME:-$HOME/.dbx}/env.sh"
fi

# Node.js 版本
NODE_VER=$(node --version 2>/dev/null || echo "none")
NODE_MAJOR=$(echo "$NODE_VER" | sed 's/^v//' | cut -d. -f1)
if [ "$NODE_MAJOR" -ge 22 ] 2>/dev/null; then
  pass "Node.js $NODE_VER"
else
  fail "Node.js 版本不满足 >= 22: $NODE_VER"
fi

# npm
if command -v npm >/dev/null 2>&1; then
  pass "npm $(npm --version)"
else
  fail "npm 未找到"
fi

# db-post 二进制
GLOBAL_PREFIX=$(npm prefix -g 2>/dev/null)
DB_POST_DIR="${GLOBAL_PREFIX}/lib/node_modules/db-post"
if [ -f "${DB_POST_DIR}/dist/index.js" ]; then
  pass "db-post 已安装到 ${DB_POST_DIR}"
else
  # fallback 安装到 $DBX_HOME/lib
  DB_POST_DIR="${DBX_HOME:-$HOME/.dbx}/lib/node_modules/db-post"
  if [ -f "${DB_POST_DIR}/dist/index.js" ]; then
    pass "db-post 已安装到 ${DB_POST_DIR} (fallback)"
  else
    fail "db-post 安装目录未找到"
  fi
fi

# ============================================================
section "4. 覆盖本地构建产物"
# ============================================================
if [ -d /workspace/dist ]; then
  rm -rf "${DB_POST_DIR}/dist"
  cp -r /workspace/dist "${DB_POST_DIR}/dist"
  chmod +x "${DB_POST_DIR}/dist/index.js" 2>/dev/null || true
  pass "已覆盖 dist/ 为本地构建产物"

  # 本地产物可能引入了 npm 已发布版本尚未包含的依赖，
  # 按本地 package.json 补齐，避免模块解析失败
  if [ -f /workspace/package.json ]; then
    MISSING=$(node -e "
      const fs = require('fs');
      const deps = Object.keys(JSON.parse(fs.readFileSync('/workspace/package.json')).dependencies || {});
      const base = '${DB_POST_DIR}/node_modules/';
      const missing = deps.filter((d) => !fs.existsSync(base + d));
      process.stdout.write(missing.join(' '));
    " 2>/dev/null)
    if [ -n "$MISSING" ]; then
      info_msg="补装缺失依赖: $MISSING"
      printf "  %s\n" "$info_msg"
      (cd "$DB_POST_DIR" && npm install --no-save --loglevel=error $MISSING >/dev/null 2>&1)
      STILL_MISSING=$(node -e "
        const fs = require('fs');
        const base = '${DB_POST_DIR}/node_modules/';
        const missing = '$MISSING'.split(' ').filter((d) => d && !fs.existsSync(base + d));
        process.stdout.write(missing.join(' '));
      " 2>/dev/null)
      if [ -z "$STILL_MISSING" ]; then
        pass "补装依赖完成"
      else
        fail "依赖仍缺失: $STILL_MISSING"
      fi
    else
      pass "依赖完整，无需补装"
    fi
  fi
else
  fail "/workspace/dist 不存在，使用 npm 安装的版本"
fi

# ============================================================
section "5. 启动服务"
# ============================================================
DBX_TOKEN=test123 DBX_TUNNEL=0 node "${DB_POST_DIR}/dist/index.js" &
SERVER_PID=$!

# 等待服务就绪（最多 15 秒）
READY=0
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  if curl -fsS http://localhost:3901/api/health >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done

if [ "$READY" = "1" ]; then
  pass "服务已启动"
else
  fail "服务未能在 15 秒内就绪"
  kill $SERVER_PID 2>/dev/null
  exit 1
fi

# ============================================================
section "6. 健康检查"
# ============================================================
HEALTH=$(curl -fsS http://localhost:3901/api/health)
echo "  $HEALTH"

# 验证所有 5 个 SQL 驱动加载
for drv in postgres mysql mssql sqlite oracle; do
  if echo "$HEALTH" | grep -q "\"$drv\""; then
    pass "驱动已加载: $drv"
  else
    fail "驱动未加载: $drv"
  fi
done

# ============================================================
section "7. 鉴权测试"
# ============================================================
# 无 Token
HTTP_CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3901/api/sql/sqlite \
  -H "Content-Type: application/json" \
  -d '{"connection":{"path":":memory:"},"sql":"SELECT 1"}')
if [ "$HTTP_CODE" = "401" ]; then
  pass "无 Token 返回 401"
else
  fail "无 Token 预期 401，实际 $HTTP_CODE"
fi

# 错误 Token
HTTP_CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3901/api/sql/sqlite \
  -H "Authorization: Bearer wrong-token" \
  -H "Content-Type: application/json" \
  -d '{"connection":{"path":":memory:"},"sql":"SELECT 1"}')
if [ "$HTTP_CODE" = "401" ]; then
  pass "错误 Token 返回 401"
else
  fail "错误 Token 预期 401，实际 $HTTP_CODE"
fi

# ============================================================
section "8. SQLite 文件库 CRUD"
# ============================================================
AUTH="-H 'Authorization: Bearer test123' -H 'Content-Type: application/json'"
API="http://localhost:3901/api/sql/sqlite"

# CREATE
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"CREATE TABLE t(id INTEGER PRIMARY KEY, name TEXT)"}')
if echo "$RESP" | grep -q '"ok":true'; then
  pass "CREATE TABLE"
else
  fail "CREATE TABLE: $RESP"
fi

# INSERT
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d "{\"connection\":{\"path\":\"/tmp/test.db\"},\"sql\":\"INSERT INTO t VALUES(1,'hello'),(2,'world'),(3,'foo')\"}")
if echo "$RESP" | grep -q '"rowCount":3'; then
  pass "INSERT 3 rows"
else
  fail "INSERT: $RESP"
fi

# SELECT
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"SELECT * FROM t ORDER BY id"}')
if echo "$RESP" | grep -q '"hello"' && echo "$RESP" | grep -q '"world"'; then
  pass "SELECT 返回正确数据"
else
  fail "SELECT: $RESP"
fi

# UPDATE
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d "{\"connection\":{\"path\":\"/tmp/test.db\"},\"sql\":\"UPDATE t SET name='updated' WHERE id=1\"}")
if echo "$RESP" | grep -q '"rowCount":1'; then
  pass "UPDATE 1 row"
else
  fail "UPDATE: $RESP"
fi

# DELETE
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"DELETE FROM t WHERE id=3"}')
if echo "$RESP" | grep -q '"rowCount":1'; then
  pass "DELETE 1 row"
else
  fail "DELETE: $RESP"
fi

# ============================================================
section "9. SQLite PRAGMA / EXPLAIN"
# ============================================================
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"PRAGMA table_info(t)"}')
if echo "$RESP" | grep -q '"name"' && echo "$RESP" | grep -q '"type"'; then
  pass "PRAGMA table_info"
else
  fail "PRAGMA: $RESP"
fi

RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"EXPLAIN QUERY PLAN SELECT * FROM t WHERE id=1"}')
if echo "$RESP" | grep -q '"ok":true'; then
  pass "EXPLAIN QUERY PLAN"
else
  fail "EXPLAIN: $RESP"
fi

# ============================================================
section "10. SQLite 只读模式"
# ============================================================
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db","mode":"readonly"},"sql":"SELECT * FROM t ORDER BY id"}')
if echo "$RESP" | grep -q '"ok":true'; then
  pass "只读 SELECT"
else
  fail "只读 SELECT: $RESP"
fi

# 只读模式写入应失败
RESP=$(curl -s -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d "{\"connection\":{\"path\":\"/tmp/test.db\",\"mode\":\"readonly\"},\"sql\":\"INSERT INTO t VALUES(99,'nope')\"}")
if echo "$RESP" | grep -q '"ok":false'; then
  pass "只读模式拒绝写入"
else
  fail "只读模式应拒绝写入: $RESP"
fi

# ============================================================
section "11. SQLite 内存库"
# ============================================================
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":":memory:","mode":"memory"},"sql":"SELECT 1+1 AS result"}')
if echo "$RESP" | grep -q '"result":2'; then
  pass "内存库 SELECT 1+1"
else
  fail "内存库: $RESP"
fi

# ============================================================
section "12. SQLite maxRows 截断"
# ============================================================
# 插入 10 条数据
for i in 10 11 12 13 14 15 16 17 18 19; do
  curl -fsS -X POST "$API" \
    -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
    -d "{\"connection\":{\"path\":\"/tmp/test.db\"},\"sql\":\"INSERT OR IGNORE INTO t VALUES($i,'row$i')\"}" >/dev/null
done

RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"SELECT * FROM t","maxRows":3}')
if echo "$RESP" | grep -q '"truncated":true'; then
  pass "maxRows 截断生效"
else
  fail "maxRows 截断: $RESP"
fi

# ============================================================
section "13. SQLite 边界语句"
# ============================================================
# WITH ... SELECT（应走查询路径）
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"WITH cte AS (SELECT * FROM t LIMIT 2) SELECT * FROM cte"}')
if echo "$RESP" | grep -q '"ok":true' && echo "$RESP" | grep -q '"rows"'; then
  pass "WITH ... SELECT"
else
  fail "WITH ... SELECT: $RESP"
fi

# VACUUM（应走 DML 路径）
RESP=$(curl -fsS -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"VACUUM"}')
if echo "$RESP" | grep -q '"ok":true'; then
  pass "VACUUM"
else
  fail "VACUUM: $RESP"
fi

# SQL 语法错误
RESP=$(curl -s -X POST "$API" \
  -H "Authorization: Bearer test123" -H "Content-Type: application/json" \
  -d '{"connection":{"path":"/tmp/test.db"},"sql":"SELECTX broken"}')
if echo "$RESP" | grep -q '"ok":false'; then
  pass "SQL 语法错误返回 ok:false"
else
  fail "SQL 语法错误: $RESP"
fi

# ============================================================
section "14. 停止服务"
# ============================================================
kill $SERVER_PID 2>/dev/null
wait $SERVER_PID 2>/dev/null || true
pass "服务已停止"

# ============================================================
# 汇总
# ============================================================
echo ""
echo "========================================="
printf "  通过: %d  失败: %d\n" "$PASS" "$FAIL"
echo "========================================="

if [ "$FAIL" -gt 0 ]; then
  exit 1
fi

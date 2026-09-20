#!/bin/bash
# 数据库驱动集成测试
# 前置: docker compose -f tests/integration/compose.yml up -d
# 用法: bash tests/integration/test-drivers.sh
set -u

cd "$(dirname "$0")/../.."
ROOT=$(pwd)

PASS=0
FAIL=0
SKIP=0
pass() { PASS=$((PASS + 1)); printf "  [PASS] %s\n" "$1"; }
fail() { FAIL=$((FAIL + 1)); printf "  [FAIL] %s\n" "$1"; }
skip() { SKIP=$((SKIP + 1)); printf "  [SKIP] %s\n" "$1"; }
section() { printf "\n=== %s ===\n" "$1"; }

TEST_PORT=13904
TOKEN=integtest
BASE="http://localhost:${TEST_PORT}"

[ ! -e "${ROOT}/node_modules" ] && ln -s service/node_modules "${ROOT}/node_modules" && LINKED=1

DBX_TOKEN=$TOKEN DBX_TUNNEL=0 PORT=$TEST_PORT node "${ROOT}/dist/index.js" >/tmp/dbx-integ.log 2>&1 &
SERVER_PID=$!

for i in $(seq 1 15); do
  curl -fsS "${BASE}/api/health" >/dev/null 2>&1 && break
  sleep 1
done

cleanup() {
  kill $SERVER_PID 2>/dev/null
  wait $SERVER_PID 2>/dev/null || true
  [ "${LINKED:-0}" = "1" ] && rm -f "${ROOT}/node_modules"
}
trap cleanup EXIT

if ! curl -fsS "${BASE}/api/health" >/dev/null 2>&1; then
  echo "服务未启动，检查 /tmp/dbx-integ.log"
  exit 1
fi

# 通用请求函数: post <path> <json>
post() {
  curl -s --max-time 30 -X POST "${BASE}$1" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "$2"
}

# 端口可达性检查（Node.js 实现，避免 nc / curl telnet 的平台差异与挂起）
port_open() {
  node -e "
    const net = require('net');
    const sock = net.connect({ host: '127.0.0.1', port: $1 });
    sock.setTimeout(2000);
    sock.on('connect', () => { sock.destroy(); process.exit(0); });
    sock.on('timeout', () => { sock.destroy(); process.exit(1); });
    sock.on('error', () => process.exit(1));
  " 2>/dev/null
}

# ============================================================
section "PostgreSQL"
# ============================================================
PG_CONN='{"host":"127.0.0.1","port":15432,"database":"dbxtest","user":"dbxtest","password":"dbxtest"}'
if port_open 15432; then
  RESP=$(post /api/ping "{\"dbType\":\"postgres\",\"connection\":${PG_CONN}}")
  echo "$RESP" | grep -q '"ok":true' && pass "ping" || fail "ping: $RESP"

  RESP=$(post /api/sql/postgres "{\"connection\":${PG_CONN},\"sql\":\"SELECT version() AS v\"}")
  echo "$RESP" | grep -q 'PostgreSQL' && pass "SELECT version()" || fail "SELECT version(): $RESP"

  RESP=$(post /api/sql/postgres "{\"connection\":${PG_CONN},\"sql\":\"CREATE TABLE IF NOT EXISTS t(id serial PRIMARY KEY, name text)\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "CREATE TABLE" || fail "CREATE TABLE: $RESP"

  RESP=$(post /api/sql/postgres "{\"connection\":${PG_CONN},\"sql\":\"INSERT INTO t(name) VALUES('pg') RETURNING id, name\"}")
  echo "$RESP" | grep -q '"pg"' && pass "INSERT ... RETURNING" || fail "INSERT ... RETURNING: $RESP"

  RESP=$(post /api/sql/postgres "{\"connection\":${PG_CONN},\"sql\":\"SELECT * FROM t ORDER BY id\"}")
  echo "$RESP" | grep -q '"pg"' && pass "SELECT" || fail "SELECT: $RESP"

  RESP=$(post /api/sql/postgres "{\"connection\":${PG_CONN},\"sql\":\"SELECT NULL AS n, 3.14::float8 AS f, now() AS ts\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "类型转换 (NULL/float/timestamp)" || fail "类型转换: $RESP"

  RESP=$(post /api/sql/postgres "{\"connection\":${PG_CONN},\"sql\":\"SELECT * FROM nonexistent_table\"}")
  echo "$RESP" | grep -q '"ok":false' && pass "错误处理" || fail "错误处理: $RESP"

  post /api/sql/postgres "{\"connection\":${PG_CONN},\"sql\":\"DROP TABLE IF EXISTS t\"}" >/dev/null
else
  skip "PostgreSQL 未就绪 (127.0.0.1:15432)"
fi

# ============================================================
section "MySQL"
# ============================================================
MY_CONN='{"host":"127.0.0.1","port":13306,"database":"dbxtest","user":"root","password":"dbxtest"}'
if port_open 13306; then
  RESP=$(post /api/ping "{\"dbType\":\"mysql\",\"connection\":${MY_CONN}}")
  echo "$RESP" | grep -q '"ok":true' && pass "ping" || fail "ping: $RESP"

  RESP=$(post /api/sql/mysql "{\"connection\":${MY_CONN},\"sql\":\"SELECT VERSION() AS v\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "SELECT VERSION()" || fail "SELECT VERSION(): $RESP"

  RESP=$(post /api/sql/mysql "{\"connection\":${MY_CONN},\"sql\":\"CREATE TABLE IF NOT EXISTS t(id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(50))\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "CREATE TABLE" || fail "CREATE TABLE: $RESP"

  RESP=$(post /api/sql/mysql "{\"connection\":${MY_CONN},\"sql\":\"INSERT INTO t(name) VALUES('mysql')\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "INSERT" || fail "INSERT: $RESP"

  RESP=$(post /api/sql/mysql "{\"connection\":${MY_CONN},\"sql\":\"SELECT * FROM t\"}")
  echo "$RESP" | grep -q '"mysql"' && pass "SELECT" || fail "SELECT: $RESP"

  RESP=$(post /api/sql/mysql "{\"connection\":${MY_CONN},\"sql\":\"SELECT 1/0 AS d, NULL AS n\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "类型转换" || fail "类型转换: $RESP"

  RESP=$(post /api/sql/mysql "{\"connection\":${MY_CONN},\"sql\":\"SELECT * FROM nonexistent_table\"}")
  echo "$RESP" | grep -q '"ok":false' && pass "错误处理" || fail "错误处理: $RESP"

  post /api/sql/mysql "{\"connection\":${MY_CONN},\"sql\":\"DROP TABLE IF EXISTS t\"}" >/dev/null
else
  skip "MySQL 未就绪 (127.0.0.1:13306)"
fi

# ============================================================
section "SQL Server"
# ============================================================
MS_CONN='{"host":"127.0.0.1","port":11433,"database":"master","user":"sa","password":"DbxTest#2024","encrypt":false,"trustServerCertificate":true}'
if port_open 11433; then
  RESP=$(post /api/ping "{\"dbType\":\"mssql\",\"connection\":${MS_CONN}}")
  echo "$RESP" | grep -q '"ok":true' && pass "ping" || fail "ping: $RESP"

  RESP=$(post /api/sql/mssql "{\"connection\":${MS_CONN},\"sql\":\"SELECT @@VERSION AS v\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "SELECT @@VERSION" || fail "SELECT @@VERSION: $RESP"

  RESP=$(post /api/sql/mssql "{\"connection\":${MS_CONN},\"sql\":\"SELECT 1 AS n, NULL AS nl, 3.14 AS f\"}")
  echo "$RESP" | grep -q '"n":1' && pass "类型转换" || fail "类型转换: $RESP"

  RESP=$(post /api/sql/mssql "{\"connection\":${MS_CONN},\"sql\":\"SELECT * FROM nonexistent_table\"}")
  echo "$RESP" | grep -q '"ok":false' && pass "错误处理" || fail "错误处理: $RESP"
else
  skip "SQL Server 未就绪 (127.0.0.1:11433)"
fi

# ============================================================
section "Oracle"
# ============================================================
# Oracle 官方镜像需接受许可且体积大，默认跳过；
# 设置 DBX_TEST_ORACLE=host:port/service 后启用
if [ -n "${DBX_TEST_ORACLE:-}" ]; then
  OR_CONN="{\"connectString\":\"${DBX_TEST_ORACLE}\",\"user\":\"${DBX_TEST_ORACLE_USER:-system}\",\"password\":\"${DBX_TEST_ORACLE_PASS:-oracle}\"}"
  RESP=$(post /api/ping "{\"dbType\":\"oracle\",\"connection\":${OR_CONN}}")
  echo "$RESP" | grep -q '"ok":true' && pass "ping (Thin 模式)" || fail "ping: $RESP"

  RESP=$(post /api/sql/oracle "{\"connection\":${OR_CONN},\"sql\":\"SELECT banner FROM v\$version\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "SELECT v\$version" || fail "SELECT v\$version: $RESP"
else
  skip "Oracle 未配置 (设置 DBX_TEST_ORACLE 启用)"
fi

# 验证 oracledb 模块能在 Thin 模式下加载（不需要 Oracle 实例）
if node -e "
  const oracledb = require('oracledb');
  if (oracledb.thin === false) { console.error('thick mode'); process.exit(1); }
  process.exit(0);
" --input-type=commonjs 2>/dev/null; then
  pass "oracledb 模块以 Thin 模式加载（无需 Instant Client）"
else
  # oracledb 是 ESM/CJS 混合，用动态 import 再试
  if node --input-type=module -e "
    const m = await import('oracledb');
    process.exit(m.default ? 0 : 1);
  " 2>/dev/null; then
    pass "oracledb 模块可加载（无需 Instant Client）"
  else
    fail "oracledb 模块加载失败"
  fi
fi

# ============================================================
section "Redis"
# ============================================================
RD_CONN='{"host":"127.0.0.1","port":16379}'
if port_open 16379; then
  RESP=$(post /api/redis/command "{\"connection\":${RD_CONN},\"command\":\"PING\"}")
  echo "$RESP" | grep -qi 'PONG' && pass "PING" || fail "PING: $RESP"

  RESP=$(post /api/redis/command "{\"connection\":${RD_CONN},\"command\":\"SET\",\"args\":[\"dbxkey\",\"dbxvalue\"]}")
  echo "$RESP" | grep -q '"ok":true' && pass "SET" || fail "SET: $RESP"

  RESP=$(post /api/redis/command "{\"connection\":${RD_CONN},\"command\":\"GET\",\"args\":[\"dbxkey\"]}")
  echo "$RESP" | grep -q 'dbxvalue' && pass "GET" || fail "GET: $RESP"

  RESP=$(post /api/redis/command "{\"connection\":${RD_CONN},\"command\":\"DEL\",\"args\":[\"dbxkey\"]}")
  echo "$RESP" | grep -q '"ok":true' && pass "DEL" || fail "DEL: $RESP"

  RESP=$(post /api/redis/command "{\"connection\":${RD_CONN},\"command\":\"NOSUCHCOMMAND\"}")
  echo "$RESP" | grep -q '"ok":false' && pass "非法命令错误处理" || fail "非法命令: $RESP"
else
  skip "Redis 未就绪 (127.0.0.1:16379)"
fi

# ============================================================
section "MongoDB"
# ============================================================
MG_CONN='{"url":"mongodb://127.0.0.1:17017","database":"dbxtest"}'
if port_open 17017; then
  RESP=$(post /api/mongodb/command "{\"connection\":${MG_CONN},\"command\":{\"ping\":1}}")
  echo "$RESP" | grep -q '"ok":true' && pass "ping 命令" || fail "ping 命令: $RESP"

  RESP=$(post /api/mongodb/command "{\"connection\":${MG_CONN},\"command\":{\"insert\":\"t\",\"documents\":[{\"name\":\"mongo\"}]}}")
  echo "$RESP" | grep -q '"ok":true' && pass "insert 文档" || fail "insert 文档: $RESP"

  RESP=$(post /api/mongodb/command "{\"connection\":${MG_CONN},\"command\":{\"find\":\"t\",\"filter\":{}}}")
  echo "$RESP" | grep -q 'mongo' && pass "find 文档" || fail "find 文档: $RESP"

  RESP=$(post /api/mongodb/command "{\"connection\":${MG_CONN},\"command\":{\"delete\":\"t\",\"deletes\":[{\"q\":{},\"limit\":0}]}}")
  echo "$RESP" | grep -q '"ok":true' && pass "delete 文档" || fail "delete 文档: $RESP"

  RESP=$(post /api/mongodb/command "{\"connection\":${MG_CONN},\"command\":{\"nosuchcommand\":1}}")
  echo "$RESP" | grep -q '"ok":false' && pass "未知命令错误处理" || fail "未知命令: $RESP"
else
  skip "MongoDB 未就绪 (127.0.0.1:17017)"
fi

# ============================================================
section "Neo4j"
# ============================================================
N4_CONN='{"url":"bolt://127.0.0.1:17687","username":"neo4j","password":"dbxtestpass"}'
if port_open 17687; then
  RESP=$(post /api/neo4j/cypher "{\"connection\":${N4_CONN},\"cypher\":\"RETURN 1 AS v\"}")
  echo "$RESP" | grep -q '"v":1' && pass "RETURN 1" || fail "RETURN 1: $RESP"

  RESP=$(post /api/neo4j/cypher "{\"connection\":${N4_CONN},\"cypher\":\"CREATE (n:DbxTest {name:'neo'}) RETURN n.name AS name\"}")
  echo "$RESP" | grep -q 'neo' && pass "CREATE 节点" || fail "CREATE 节点: $RESP"

  RESP=$(post /api/neo4j/cypher "{\"connection\":${N4_CONN},\"cypher\":\"MATCH (n:DbxTest) DETACH DELETE n\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "DELETE 节点" || fail "DELETE 节点: $RESP"

  RESP=$(post /api/neo4j/cypher "{\"connection\":${N4_CONN},\"cypher\":\"INVALID CYPHER\"}")
  echo "$RESP" | grep -q '"ok":false' && pass "语法错误处理" || fail "语法错误: $RESP"
else
  skip "Neo4j 未就绪 (127.0.0.1:17687)"
fi

# ============================================================
section "Elasticsearch"
# ============================================================
ES_CONN='{"url":"http://127.0.0.1:19200"}'
if port_open 19200; then
  RESP=$(post /api/elasticsearch/request "{\"connection\":${ES_CONN},\"method\":\"GET\",\"path\":\"/_cluster/health\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "集群健康" || fail "集群健康: $RESP"

  RESP=$(post /api/elasticsearch/request "{\"connection\":${ES_CONN},\"method\":\"PUT\",\"path\":\"/dbxtest/_doc/1\",\"body\":{\"name\":\"es\"}}")
  echo "$RESP" | grep -q '"ok":true' && pass "索引文档" || fail "索引文档: $RESP"

  RESP=$(post /api/elasticsearch/request "{\"connection\":${ES_CONN},\"method\":\"GET\",\"path\":\"/dbxtest/_doc/1\"}")
  echo "$RESP" | grep -q '"es"' && pass "获取文档" || fail "获取文档: $RESP"

  RESP=$(post /api/elasticsearch/request "{\"connection\":${ES_CONN},\"method\":\"DELETE\",\"path\":\"/dbxtest\"}")
  echo "$RESP" | grep -q '"ok":true' && pass "删除索引" || fail "删除索引: $RESP"
else
  skip "Elasticsearch 未就绪 (127.0.0.1:19200)"
fi

# ============================================================
echo ""
echo "========================================="
printf "  通过: %d  失败: %d  跳过: %d\n" "$PASS" "$FAIL" "$SKIP"
echo "========================================="
[ "$FAIL" -gt 0 ] && exit 1 || exit 0

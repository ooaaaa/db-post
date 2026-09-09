#!/bin/bash
# Neo4j 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "Neo4j"

N4_CONN='{"url":"bolt://127.0.0.1:7687","username":"neo4j","password":"neo4jtest"}'

# 连接测试
resp=$(http_post "/api/neo4j/cypher" "{\"connection\":$N4_CONN,\"cypher\":\"RETURN 1 AS n\"}")
assert_ok "$resp" "RETURN 1 连接正常"
assert_eq "$resp" '.data.rows[0].n' '1' "返回值 n=1"

# 创建节点
resp=$(http_post "/api/neo4j/cypher" "{\"connection\":$N4_CONN,\"cypher\":\"CREATE (u:DbxTestUser {name: 'alice', age: 25}) RETURN u\"}")
assert_ok "$resp" "CREATE 节点"

# 查询
resp=$(http_post "/api/neo4j/cypher" "{\"connection\":$N4_CONN,\"cypher\":\"MATCH (u:DbxTestUser) RETURN u.name AS name, u.age AS age\"}")
assert_ok "$resp" "MATCH 查询"
assert_gt0 "$resp" '.data.rowCount' "rowCount > 0"

# 参数化查询
resp=$(http_post "/api/neo4j/cypher" "{\"connection\":$N4_CONN,\"cypher\":\"MATCH (u:DbxTestUser) WHERE u.age > \$minAge RETURN u.name AS name\",\"params\":{\"minAge\":20}}")
assert_ok "$resp" "参数化查询"

# 清理
resp=$(http_post "/api/neo4j/cypher" "{\"connection\":$N4_CONN,\"cypher\":\"MATCH (u:DbxTestUser) DELETE u\"}")
assert_ok "$resp" "DELETE 清理"

# Cypher 语法错误
resp=$(http_post "/api/neo4j/cypher" "{\"connection\":$N4_CONN,\"cypher\":\"MATC (n) RETURN n\"}")
assert_fail "$resp" "Cypher 语法错误返回失败"
assert_eq "$resp" '.error.code' 'QUERY_ERROR' "错误码 QUERY_ERROR"

# 参数校验：缺 cypher
resp=$(http_post "/api/neo4j/cypher" "{\"connection\":$N4_CONN}")
assert_fail "$resp" "缺 cypher 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

print_summary
exit $?

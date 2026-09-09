#!/bin/bash
# PostgreSQL 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "PostgreSQL"

PG_CONN='{"host":"127.0.0.1","port":5432,"database":"postgres","user":"postgres","password":"postgres"}'

# 连接测试
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN,\"sql\":\"SELECT 1 AS n\"}")
assert_ok "$resp" "SELECT 1 连接正常"
assert_eq "$resp" '.data.rows[0].n' '1' "SELECT 1 返回值"

# 查询 users 表
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN,\"sql\":\"SELECT * FROM users ORDER BY id\"}")
assert_ok "$resp" "查询 users 表"
assert_eq "$resp" '.data.command' 'SELECT' "command=SELECT"
assert_gt0 "$resp" '.data.rowCount' "rowCount > 0"
assert_eq "$resp" '.data.rows[0].username' 'zhangsan' "第一行 username=zhangsan"

# columns 元信息
assert_gt0 "$resp" '.data.columns | length' "columns 非空"

# maxRows 限制
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN,\"sql\":\"SELECT * FROM users\",\"maxRows\":2}")
assert_ok "$resp" "maxRows=2"
assert_eq "$resp" '.data.rows | length' '2' "返回 2 行"
assert_eq "$resp" '.data.truncated' 'true' "truncated=true"

# INSERT
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN,\"sql\":\"INSERT INTO users(username,email) VALUES('testuser','test@test.com')\"}")
assert_ok "$resp" "INSERT 成功"
assert_eq "$resp" '.data.command' 'INSERT' "command=INSERT"

# UPDATE
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN,\"sql\":\"UPDATE users SET status='inactive' WHERE username='testuser'\"}")
assert_ok "$resp" "UPDATE 成功"
assert_eq "$resp" '.data.command' 'UPDATE' "command=UPDATE"

# DELETE（清理测试数据）
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN,\"sql\":\"DELETE FROM users WHERE username='testuser'\"}")
assert_ok "$resp" "DELETE 成功"
assert_eq "$resp" '.data.command' 'DELETE' "command=DELETE"

# SQL 语法错误
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN,\"sql\":\"SELEC 1\"}")
assert_fail "$resp" "SQL 语法错误返回失败"
assert_eq "$resp" '.error.code' 'QUERY_ERROR' "错误码 QUERY_ERROR"

# 错误连接信息
resp=$(http_post "/api/sql/postgres" '{"connection":{"host":"127.0.0.1","port":54321,"database":"noexist","user":"nobody","password":"x"},"sql":"SELECT 1"}')
assert_fail "$resp" "错误连接返回失败"

# 参数校验：缺 sql
resp=$(http_post "/api/sql/postgres" "{\"connection\":$PG_CONN}")
assert_fail "$resp" "缺 sql 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 参数校验：缺 connection
resp=$(http_post "/api/sql/postgres" '{"sql":"SELECT 1"}')
assert_fail "$resp" "缺 connection 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

print_summary
exit $?

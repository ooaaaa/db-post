#!/bin/bash
# SQLite 测试（无需 Docker，使用内存模式 + 临时文件）
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "SQLite"

SL_CONN='{"path":":memory:","mode":"memory"}'

# 连接测试
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN,\"sql\":\"SELECT 1 AS n\"}")
assert_ok "$resp" "SELECT 1 连接正常"
assert_eq "$resp" '.data.rows[0].n' '1' "SELECT 1 返回值"

# 内存模式每次连接独立，用临时文件测 CRUD
SL_FILE="/tmp/dbx_test_$$.db"
SL_CONN_FILE="{\"path\":\"$SL_FILE\"}"

# 创建表
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, age INTEGER)\"}")
assert_ok "$resp" "CREATE TABLE"

# INSERT
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"INSERT INTO users(name, age) VALUES('alice', 25)\"}")
assert_ok "$resp" "INSERT 成功"
assert_gt0 "$resp" '.data.rowCount' "rowCount > 0"

resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"INSERT INTO users(name, age) VALUES('bob', 30)\"}")
assert_ok "$resp" "INSERT 第二条"

resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"INSERT INTO users(name, age) VALUES('charlie', 35)\"}")
assert_ok "$resp" "INSERT 第三条"

# SELECT
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"SELECT * FROM users ORDER BY id\"}")
assert_ok "$resp" "SELECT *"
assert_eq "$resp" '.data.rows[0].name' 'alice' "第一行 name=alice"
assert_eq "$resp" '.data.rows | length' '3' "共 3 行"

# maxRows 截断
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"SELECT * FROM users\",\"maxRows\":1}")
assert_ok "$resp" "maxRows=1"
assert_eq "$resp" '.data.rows | length' '1' "返回 1 行"
assert_eq "$resp" '.data.truncated' 'true' "truncated=true"

# UPDATE
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"UPDATE users SET age=26 WHERE name='alice'\"}")
assert_ok "$resp" "UPDATE 成功"

# DELETE
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"DELETE FROM users WHERE name='charlie'\"}")
assert_ok "$resp" "DELETE 成功"

# 验证删除
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"SELECT count(*) AS cnt FROM users\"}")
assert_ok "$resp" "count 验证"
assert_eq "$resp" '.data.rows[0].cnt' '2' "剩余 2 行"

# SQL 语法错误
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE,\"sql\":\"SELEC 1\"}")
assert_fail "$resp" "SQL 语法错误返回失败"
assert_eq "$resp" '.error.code' 'QUERY_ERROR' "错误码 QUERY_ERROR"

# 参数校验：缺 sql
resp=$(http_post "/api/sql/sqlite" "{\"connection\":$SL_CONN_FILE}")
assert_fail "$resp" "缺 sql 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 清理临时文件
rm -f "$SL_FILE" 2>/dev/null

print_summary
exit $?

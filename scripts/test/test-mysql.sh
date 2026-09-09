#!/bin/bash
# MySQL 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "MySQL"

MY_CONN='{"host":"127.0.0.1","port":3306,"database":"demo","user":"root","password":"root"}'

# 连接测试
resp=$(http_post "/api/sql/mysql" "{\"connection\":$MY_CONN,\"sql\":\"SELECT 1 AS n\"}")
assert_ok "$resp" "SELECT 1 连接正常"

# 查询 users 表
resp=$(http_post "/api/sql/mysql" "{\"connection\":$MY_CONN,\"sql\":\"SELECT * FROM users ORDER BY id\"}")
assert_ok "$resp" "查询 users 表"
# MySQL driver 不返回 command 字段，检查 rows 非空即可
assert_gt0 "$resp" '.data.rows | length' "rows 非空"
assert_gt0 "$resp" '.data.rowCount' "rowCount > 0"
assert_eq "$resp" '.data.rows[0].username' 'zhangsan' "第一行 username=zhangsan"

# maxRows 限制
resp=$(http_post "/api/sql/mysql" "{\"connection\":$MY_CONN,\"sql\":\"SELECT * FROM users\",\"maxRows\":1}")
assert_ok "$resp" "maxRows=1"
assert_eq "$resp" '.data.rowCount' '1' "返回 1 行"
assert_eq "$resp" '.data.truncated' 'true' "truncated=true"

# INSERT
resp=$(http_post "/api/sql/mysql" "{\"connection\":$MY_CONN,\"sql\":\"INSERT INTO users(username,email) VALUES('testuser','test@test.com')\"}")
assert_ok "$resp" "INSERT 成功"

# UPDATE
resp=$(http_post "/api/sql/mysql" "{\"connection\":$MY_CONN,\"sql\":\"UPDATE users SET status='inactive' WHERE username='testuser'\"}")
assert_ok "$resp" "UPDATE 成功"

# DELETE（清理）
resp=$(http_post "/api/sql/mysql" "{\"connection\":$MY_CONN,\"sql\":\"DELETE FROM users WHERE username='testuser'\"}")
assert_ok "$resp" "DELETE 成功"

# SQL 语法错误
resp=$(http_post "/api/sql/mysql" "{\"connection\":$MY_CONN,\"sql\":\"SELEC 1\"}")
assert_fail "$resp" "SQL 语法错误返回失败"
assert_eq "$resp" '.error.code' 'QUERY_ERROR' "错误码 QUERY_ERROR"

# 错误连接
resp=$(http_post "/api/sql/mysql" '{"connection":{"host":"127.0.0.1","port":33061,"database":"noexist","user":"nobody","password":"x"},"sql":"SELECT 1"}')
assert_fail "$resp" "错误连接返回失败"

print_summary
exit $?

#!/bin/bash
# SQL Server 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "SQL Server"

MS_CONN='{"host":"127.0.0.1","port":1433,"database":"master","user":"sa","password":"Dbx@Test123","trustServerCertificate":true}'

# 连接测试
resp=$(http_post "/api/sql/mssql" "{\"connection\":$MS_CONN,\"sql\":\"SELECT 1 AS n\"}")
assert_ok "$resp" "SELECT 1 连接正常"

# 系统表查询
resp=$(http_post "/api/sql/mssql" "{\"connection\":$MS_CONN,\"sql\":\"SELECT TOP 3 name FROM sys.databases\"}")
assert_ok "$resp" "查询 sys.databases"
assert_gt0 "$resp" '.data.rowCount' "rowCount > 0"

# 创建测试表 + 插入 + 查询 + 清理
resp=$(http_post "/api/sql/mssql" "{\"connection\":$MS_CONN,\"sql\":\"IF OBJECT_ID('dbo.dbx_test','U') IS NOT NULL DROP TABLE dbo.dbx_test; CREATE TABLE dbo.dbx_test(id INT IDENTITY PRIMARY KEY, name NVARCHAR(50))\"}")
assert_ok "$resp" "创建测试表"

resp=$(http_post "/api/sql/mssql" "{\"connection\":$MS_CONN,\"sql\":\"INSERT INTO dbo.dbx_test(name) VALUES('hello')\"}")
assert_ok "$resp" "INSERT 成功"

resp=$(http_post "/api/sql/mssql" "{\"connection\":$MS_CONN,\"sql\":\"SELECT * FROM dbo.dbx_test\"}")
assert_ok "$resp" "查询测试表"
assert_eq "$resp" '.data.rows[0].name' 'hello' "name=hello"

resp=$(http_post "/api/sql/mssql" "{\"connection\":$MS_CONN,\"sql\":\"DROP TABLE dbo.dbx_test\"}")
assert_ok "$resp" "清理测试表"

# SQL 语法错误
resp=$(http_post "/api/sql/mssql" "{\"connection\":$MS_CONN,\"sql\":\"SELEC 1\"}")
assert_fail "$resp" "SQL 语法错误返回失败"
assert_eq "$resp" '.error.code' 'QUERY_ERROR' "错误码 QUERY_ERROR"

print_summary
exit $?

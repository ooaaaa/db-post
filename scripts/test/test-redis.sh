#!/bin/bash
# Redis 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "Redis"

RD_CONN='{"host":"127.0.0.1","port":6379}'

# PING
resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"PING\"}")
assert_ok "$resp" "PING"
assert_eq "$resp" '.data.result' 'PONG' "返回 PONG"
assert_eq "$resp" '.data.type' 'status' "type=status"

# SET / GET / DEL
resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"SET\",\"args\":[\"dbx:test:key\",\"hello\"]}")
assert_ok "$resp" "SET"
assert_eq "$resp" '.data.result' 'OK' "SET 返回 OK"

resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"GET\",\"args\":[\"dbx:test:key\"]}")
assert_ok "$resp" "GET"
assert_eq "$resp" '.data.result' 'hello' "GET 返回 hello"
assert_eq "$resp" '.data.type' 'string' "type=string"

resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"DEL\",\"args\":[\"dbx:test:key\"]}")
assert_ok "$resp" "DEL"
assert_eq "$resp" '.data.type' 'integer' "type=integer"

# GET 已删除的 key
resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"GET\",\"args\":[\"dbx:test:key\"]}")
assert_ok "$resp" "GET 已删除 key"
assert_eq "$resp" '.data.result' 'null' "返回 null"
assert_eq "$resp" '.data.type' 'null' "type=null"

# HSET / HGETALL / DEL
resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"HSET\",\"args\":[\"dbx:test:hash\",\"name\",\"alice\",\"age\",\"30\"]}")
assert_ok "$resp" "HSET"

resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"HGETALL\",\"args\":[\"dbx:test:hash\"]}")
assert_ok "$resp" "HGETALL"
assert_eq "$resp" '.data.type' 'array' "type=array"

resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"DEL\",\"args\":[\"dbx:test:hash\"]}")
assert_ok "$resp" "DEL hash"

# INFO
resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN,\"command\":\"INFO\",\"args\":[\"server\"]}")
assert_ok "$resp" "INFO server"
assert_eq "$resp" '.data.type' 'string' "type=string"

# 参数校验：缺 command
resp=$(http_post "/api/redis/command" "{\"connection\":$RD_CONN}")
assert_fail "$resp" "缺 command 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 错误连接
resp=$(http_post "/api/redis/command" '{"connection":{"host":"127.0.0.1","port":16379},"command":"PING"}')
assert_fail "$resp" "错误连接返回失败"

print_summary
exit $?

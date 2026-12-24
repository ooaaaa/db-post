#!/bin/bash
# RabbitMQ 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "RabbitMQ"

RB_CONN='{"url":"http://127.0.0.1:15672","username":"guest","password":"guest"}'

# 集群信息
resp=$(http_post "/api/mq/rabbitmq/admin" "{\"connection\":$RB_CONN,\"action\":\"clusterInfo\"}")
assert_ok "$resp" "clusterInfo"

# listTopics
resp=$(http_post "/api/mq/rabbitmq/admin" "{\"connection\":$RB_CONN,\"action\":\"listTopics\"}")
assert_ok "$resp" "listTopics"

# listExchanges
resp=$(http_post "/api/mq/rabbitmq/admin" "{\"connection\":$RB_CONN,\"action\":\"listExchanges\"}")
assert_ok "$resp" "listExchanges"

# createTopic
resp=$(http_post "/api/mq/rabbitmq/admin" "{\"connection\":$RB_CONN,\"action\":\"createTopic\",\"params\":{\"topic\":\"dbx-test-queue\"}}")
assert_ok "$resp" "createTopic (queue)"

# 发送消息
resp=$(http_post "/api/mq/rabbitmq/message" "{\"connection\":$RB_CONN,\"action\":\"send\",\"params\":{\"topic\":\"dbx-test-queue\",\"value\":\"hello rabbitmq\"}}")
assert_ok "$resp" "send 消息"

# peek
resp=$(http_post "/api/mq/rabbitmq/message" "{\"connection\":$RB_CONN,\"action\":\"peek\",\"params\":{\"topic\":\"dbx-test-queue\",\"count\":5}}")
assert_ok "$resp" "peek 消息"

# 删除 Queue
resp=$(http_post "/api/mq/rabbitmq/admin" "{\"connection\":$RB_CONN,\"action\":\"deleteTopic\",\"params\":{\"topic\":\"dbx-test-queue\"}}")
assert_ok "$resp" "deleteTopic (queue)"

# 参数校验
resp=$(http_post "/api/mq/rabbitmq/admin" "{\"connection\":$RB_CONN}")
assert_fail "$resp" "缺 action 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

print_summary
exit $?

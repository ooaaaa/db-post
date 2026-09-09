#!/bin/bash
# RocketMQ 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "RocketMQ"

RQ_CONN='{"namesrvAddr":"127.0.0.1:9876"}'

# 集群信息
resp=$(http_post "/api/mq/rocketmq/admin" "{\"connection\":$RQ_CONN,\"action\":\"clusterInfo\"}")
assert_ok "$resp" "clusterInfo"

# listTopics
resp=$(http_post "/api/mq/rocketmq/admin" "{\"connection\":$RQ_CONN,\"action\":\"listTopics\"}")
assert_ok "$resp" "listTopics"

# createTopic
resp=$(http_post "/api/mq/rocketmq/admin" "{\"connection\":$RQ_CONN,\"action\":\"createTopic\",\"params\":{\"topic\":\"dbx-test-topic\"}}")
assert_ok "$resp" "createTopic"

sleep 2

# topicDetail
resp=$(http_post "/api/mq/rocketmq/admin" "{\"connection\":$RQ_CONN,\"action\":\"topicDetail\",\"params\":{\"topic\":\"dbx-test-topic\"}}")
assert_ok "$resp" "topicDetail"

# 发送消息
resp=$(http_post "/api/mq/rocketmq/message" "{\"connection\":$RQ_CONN,\"action\":\"send\",\"params\":{\"topic\":\"dbx-test-topic\",\"value\":\"hello rocketmq\",\"tag\":\"test\"}}")
assert_ok "$resp" "send 消息"

# listConsumerGroups
resp=$(http_post "/api/mq/rocketmq/admin" "{\"connection\":$RQ_CONN,\"action\":\"listConsumerGroups\"}")
assert_ok "$resp" "listConsumerGroups"

# deleteTopic
resp=$(http_post "/api/mq/rocketmq/admin" "{\"connection\":$RQ_CONN,\"action\":\"deleteTopic\",\"params\":{\"topic\":\"dbx-test-topic\"}}")
assert_ok "$resp" "deleteTopic"

# 参数校验
resp=$(http_post "/api/mq/rocketmq/admin" "{\"connection\":$RQ_CONN}")
assert_fail "$resp" "缺 action 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

print_summary
exit $?

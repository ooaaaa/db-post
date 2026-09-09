#!/bin/bash
# Kafka 测试
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
boot

suite "Kafka"

KF_CONN='{"brokers":"127.0.0.1:9092"}'

# 集群信息
resp=$(http_post "/api/mq/kafka/admin" "{\"connection\":$KF_CONN,\"action\":\"clusterInfo\"}")
assert_ok "$resp" "clusterInfo"

# 创建 Topic
resp=$(http_post "/api/mq/kafka/admin" "{\"connection\":$KF_CONN,\"action\":\"createTopic\",\"params\":{\"topic\":\"dbx-test-topic\"}}")
assert_ok "$resp" "createTopic"

sleep 2

# listTopics
resp=$(http_post "/api/mq/kafka/admin" "{\"connection\":$KF_CONN,\"action\":\"listTopics\"}")
assert_ok "$resp" "listTopics"

# topicDetail
resp=$(http_post "/api/mq/kafka/admin" "{\"connection\":$KF_CONN,\"action\":\"topicDetail\",\"params\":{\"topic\":\"dbx-test-topic\"}}")
assert_ok "$resp" "topicDetail"

# 发送消息
resp=$(http_post "/api/mq/kafka/message" "{\"connection\":$KF_CONN,\"action\":\"send\",\"params\":{\"topic\":\"dbx-test-topic\",\"key\":\"k1\",\"value\":\"{\\\"hello\\\":\\\"world\\\"}\"}}")
assert_ok "$resp" "send 消息"

# peek 消息
sleep 1
resp=$(http_post "/api/mq/kafka/message" "{\"connection\":$KF_CONN,\"action\":\"peek\",\"params\":{\"topic\":\"dbx-test-topic\",\"count\":5}}")
assert_ok "$resp" "peek 消息"

# listConsumerGroups
resp=$(http_post "/api/mq/kafka/admin" "{\"connection\":$KF_CONN,\"action\":\"listConsumerGroups\"}")
assert_ok "$resp" "listConsumerGroups"

# 删除 Topic
resp=$(http_post "/api/mq/kafka/admin" "{\"connection\":$KF_CONN,\"action\":\"deleteTopic\",\"params\":{\"topic\":\"dbx-test-topic\"}}")
assert_ok "$resp" "deleteTopic"

# 参数校验：缺 action
resp=$(http_post "/api/mq/kafka/admin" "{\"connection\":$KF_CONN}")
assert_fail "$resp" "缺 action 返回失败"
assert_eq "$resp" '.error.code' 'VALIDATION_ERROR' "错误码 VALIDATION_ERROR"

# 不支持的 MQ 类型
resp=$(http_post "/api/mq/nats/admin" "{\"connection\":{},\"action\":\"listTopics\"}")
assert_fail "$resp" "不支持的 MQ 类型"
assert_eq "$resp" '.error.code' 'UNSUPPORTED_TYPE' "错误码 UNSUPPORTED_TYPE"

print_summary
exit $?

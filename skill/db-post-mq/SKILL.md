---
name: db-post-mq
description: 通过 db-post HTTP 网关操作 Kafka、RabbitMQ 和 RocketMQ
---

# db-post MQ

## 使用前

首次调用时主动询问网关地址、访问 Token、消息队列类型和连接信息。已在当前会话提供的信息直接复用，不重复询问，不要求用户配置环境变量。将询问结果作为当前操作的临时 `DB_POST_URL` 和 `DBX_TOKEN` 使用，不写入文件或日志。

管理操作使用 `POST $DB_POST_URL/api/mq/{mqType}/admin`，消息操作使用 `POST $DB_POST_URL/api/mq/{mqType}/message`。`mqType` 为 `kafka`、`rabbitmq` 或 `rocketmq`。

```bash
curl -fsS -X POST "$DB_POST_URL/api/mq/kafka/admin" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"connection":{"brokers":"127.0.0.1:9092"},"action":"listTopics","params":{},"timeout":10000}'
```

连接参数：

- Kafka：`brokers`，可选 `sasl`、`ssl`
- RabbitMQ：Management API 的 `url`、`username`、`password`，可选 `vhost`
- RocketMQ：`namesrvAddr`，可选 `accessKey`、`secretKey`

`timeout` 范围为 1000～60000 毫秒，默认 10000。消息接口的 `params` 必填。

## 能力

- Kafka admin：`clusterInfo`、`listTopics`、`topicDetail`、`topicPartitions`、`createTopic`、`deleteTopic`、`listConsumerGroups`、`consumerProgress`、`resetOffset`
- Kafka message：`send`、`queryByOffset`、`peek`
- RabbitMQ admin：上述通用管理动作，以及 `listExchanges`、`listBindings`、`createExchange`、`deleteExchange`、`createBinding`
- RabbitMQ message：`send`、`peek`
- RocketMQ admin：集群、Topic、消费组相关 action 当前仅返回 Dashboard/mqadmin 操作提示
- RocketMQ message：`send` 和查询 action 当前仅返回 SDK/Dashboard 操作提示，不代表消息已发送或查到

发送消息示例参数：Kafka 使用 `topic`、`value`，RabbitMQ 可使用 `exchange`、`routingKey`、`value`。删除 Topic、重置位点、清空队列前必须明确影响范围。
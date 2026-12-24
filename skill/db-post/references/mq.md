# 消息队列

管理操作：`POST $DB_POST_URL/api/mq/{mqType}/admin`

消息操作：`POST $DB_POST_URL/api/mq/{mqType}/message`

`mqType`：`kafka`、`rabbitmq`、`rocketmq`

## 连接参数

Kafka：

| 字段 | 必填 | 说明 |
|---|---|---|
| `brokers` | 是 | `host:port` 列表，逗号分隔 |
| `sasl` | 否 | `{mechanism, username, password}`，`mechanism` 为 `plain`、`scram-sha-256`、`scram-sha-512` |
| `ssl` | 否 | 是否启用 TLS |

RabbitMQ：

| 字段 | 必填 | 说明 |
|---|---|---|
| `url` | 是 | Management API 地址，如 `http://127.0.0.1:15672` |
| `username` | 是 | Management API 用户名 |
| `password` | 是 | Management API 密码 |
| `vhost` | 否 | 默认 `/` |

RocketMQ：

| 字段 | 必填 | 说明 |
|---|---|---|
| `namesrvAddr` | 是 | NameServer 地址列表，分号分隔 |
| `accessKey`、`secretKey` | 否 | 同时提供时启用 ACL v1 签名，只提供一个会被参数校验拒绝 |

## 请求

```bash
curl -fsS -X POST "$DB_POST_URL/api/mq/kafka/admin" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"connection":{"brokers":"127.0.0.1:9092"},"action":"listTopics","params":{},"timeout":10000}'
```

| 字段 | 说明 |
|---|---|
| `action` | 必填，白名单随 `mqType` 不同，见下 |
| `params` | admin 可省略，message 必填 |
| `timeout` | `1000～60000` 毫秒，默认 `10000` |

## 管理 action

三种 MQ 通用：`clusterInfo`、`listTopics`、`topicDetail`、`createTopic`、`deleteTopic`、`listConsumerGroups`、`consumerProgress`、`resetOffset`

- Kafka 独有：`topicPartitions`
- RabbitMQ 独有：`listExchanges`、`listBindings`、`createExchange`、`deleteExchange`、`createBinding`
- RocketMQ 独有：`topicRoute`、`topicStats`

params：

| action | params |
|---|---|
| `topicDetail`、`topicPartitions`、`topicRoute`、`topicStats`、`deleteTopic` | `{topic}` |
| `createTopic` | `{topic, numPartitions?, replicationFactor?, durable?, autoDelete?}` |
| `consumerProgress` | `{group, topic?}` |
| `resetOffset` | `{group, topic, position?, timestamp?}` |
| `listBindings`、`deleteExchange` | `{exchange}` |
| `createExchange` | `{exchange, type?, durable?}` |
| `createBinding` | `{exchange, queue, routingKey?}` |

`resetOffset` 的 `position` 为 `earliest`、`latest` 或 `timestamp`，使用 `timestamp` 时格式为毫秒时间戳。

## 消息 action

| mqType | 支持的 action |
|---|---|
| Kafka | `send`、`queryByOffset`、`queryByTime`、`peek` |
| RabbitMQ | `send`、`peek` |
| RocketMQ | `send`、`queryByOffset`、`queryByTime`、`queryById`、`queryByKey`、`peek` |

params：

| action | params |
|---|---|
| `send` | `{topic, value, key?, partition?, headers?, tag?}` |
| `queryByOffset` | `{topic, offset, partition?, count?}` |
| `queryByTime` | `{topic, begin, end?, partition?, maxCount?}` |
| `queryById` | `{msgId, topic?}`，仅 RocketMQ |
| `queryByKey` | `{topic, key, maxCount?}`，仅 RocketMQ |
| `peek` | `{topic, count?, partition?}` |

- `count`、`maxCount` 范围 `1～100`，默认 `10`
- `queryByTime` 的 `begin`、`end` 为毫秒时间戳
- RabbitMQ 的 `send` 还支持 `exchange?`、`routingKey?`；`peek` 可用 `queue` 代替 `topic`
- RabbitMQ 不支持 `queryByOffset`、`queryByTime`、`queryById`、`queryByKey`，会返回带说明的 `QUERY_ERROR`，不要重试

## 不同实现的语义差异

- RabbitMQ 没有 Topic 和消费组概念：`topic` 对应队列名；`listTopics` 返回队列；`listConsumerGroups` 返回 consumer 列表；`consumerProgress` 的 `group` 传队列名；`resetOffset` 等价清空队列内容
- RocketMQ 创建 Topic 会向所有 Broker master 下发；删除 Topic 还会同步删除 NameServer 上的路由
- Kafka 的 `topicDetail` 返回分区、位点、消息数和配置

## 响应

消息对象尽量统一：Kafka 与 RocketMQ 返回 `{"topic","partition","offset","key","value","timestamp","headers","tag"}`，RabbitMQ 返回 `{"topic","key","value","timestamp","headers","exchange","redelivered"}`。

`send` 返回写入结果：Kafka 为 `{topic, partition, offset}`，RocketMQ 为 `{topic, partition, offset, msgId, brokerName}`，RabbitMQ 为 `{exchange, routingKey, routed}`。

查询类返回 `{messages, totalFound}`，部分 action 附带 `minOffset`、`maxOffset`、`startOffset`。

## 注意

- 管理类写操作和 `send` 按 SKILL.md「写操作流程」生成审计文件并等用户确认；删除 Topic、重置消费位点、清空队列属于破坏性操作，还需说明消息量和消费积压
- RabbitMQ 的 `peek` 用 `ack_requeue_true` 实现，不消费消息但会给消息打上 redelivered 标记，预览后要向用户说明
- 消费进度、位点查询依赖管理 API，旧版本 broker 可能返回不支持，按 `error.message` 判断
- 消息内容可能包含业务敏感数据，不要在日志或回复中原样输出大量消息体

# 消息队列 API

## 要求

- **无状态**：每次请求自带连接信息，服务端不维护消费者组状态和长连接
- **通用性**：统一接口覆盖 Kafka、RabbitMQ、RocketMQ，通过 URL 路径参数区分 MQ 类型
- **统一响应格式**：与关系型数据库 API 共用 `ok` / `error` 外层结构
- **Agent 友好**：错误码稳定、响应结构可预测

## 支持的类型

| mqType | 中间件 | 后端驱动 | 说明 |
|---|---|---|---|
| `kafka` | Apache Kafka | `kafkajs` | 含 Confluent、AWS MSK 等兼容实现 |
| `rabbitmq` | RabbitMQ | HTTP Management API | 通过 RabbitMQ Management 插件访问 |
| `rocketmq` | Apache RocketMQ | HTTP 管理 API + `rocketmq-client-nodejs` | 4.x / 5.x |

## 设计思路

三种消息队列的核心操作高度同构：

| 操作 | Kafka | RabbitMQ | RocketMQ |
|---|---|---|---|
| 消息目标 | Topic | Queue (+ Exchange) | Topic |
| 消费者分组 | Consumer Group | Consumer (Queue 绑定) | Consumer Group |
| 消费进度 | Group Offset / Lag | Unacked / Ready 计数 | Queue Offset / Lag |
| 消息发送 | Produce to Topic | Publish to Exchange | Send to Topic |
| 消息查询 | 按 Offset/时间 | 按 Queue Get | 按 MsgId/Key/时间 |
| 集群信息 | Broker/Controller | Node/Cluster | NameServer/Broker |

差异点（通过 `params` 吸收）：
- RabbitMQ 有 Exchange / Binding / VHost 概念，作为 `params` 中的可选字段
- Kafka 有 Partition 级操作，作为 `params.partition` 传入
- RocketMQ 有 Tag 概念，作为 `params.tag` 传入

统一为两个接口：**admin**（管理查询）和 **message**（消息操作），`mqType` 通过 URL 路径参数传递。

## 接口定义

### 管理查询

```
POST /api/mq/{mqType}/admin
```

#### Path 参数

| 参数 | 值 |
|---|---|
| `mqType` | `kafka` / `rabbitmq` / `rocketmq` |

#### 认证

```
Authorization: Bearer <DBX_TOKEN>
Content-Type: application/json
```

#### 请求体

```json
{
  "connection": {
    "brokers": "127.0.0.1:9092"
  },
  "action": "listTopics",
  "params": {},
  "timeout": 10000
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | 连接参数，结构随 `mqType` 变化 |
| `action` | `string` | 是 | 操作类型，见下方 action 列表 |
| `params` | `object` | 否 | action 对应的参数，默认 `{}` |
| `timeout` | `number` | 否 | 超时（毫秒），默认 10000，最大 60000 |

#### 连接参数定义

**Kafka** (`mqType: "kafka"`)

```json
{
  "brokers": "127.0.0.1:9092,127.0.0.1:9093",
  "sasl": {
    "mechanism": "plain",
    "username": "user",
    "password": "pass"
  },
  "ssl": false
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `brokers` | `string` | 是 | Broker 地址，多个用 `,` 分隔 |
| `sasl` | `object` | 否 | SASL 认证：`mechanism` (`plain`/`scram-sha-256`/`scram-sha-512`) + `username` + `password` |
| `ssl` | `boolean` | 否 | `false` |

**RabbitMQ** (`mqType: "rabbitmq"`)

```json
{
  "url": "http://127.0.0.1:15672",
  "username": "guest",
  "password": "guest",
  "vhost": "/"
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `url` | `string` | 是 | Management API 地址（HTTP 端口，通常 15672） |
| `username` | `string` | 是 | - |
| `password` | `string` | 是 | - |
| `vhost` | `string` | 否 | `/` |

**RocketMQ** (`mqType: "rocketmq"`)

```json
{
  "namesrvAddr": "127.0.0.1:9876",
  "accessKey": null,
  "secretKey": null
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `namesrvAddr` | `string` | 是 | NameServer 地址，多个用 `;` 分隔 |
| `accessKey` | `string` | 否 | ACL 访问密钥 |
| `secretKey` | `string` | 否 | ACL 秘密密钥 |

#### 通用 action 列表

以下 action 三种 MQ 通用，Service 内部翻译为各 MQ 的原生操作。

**集群信息**

| action | params | 说明 |
|---|---|---|
| `clusterInfo` | - | 集群信息（节点列表、版本、角色） |

**Topic / Queue 管理**

| action | params | 说明 |
|---|---|---|
| `listTopics` | - | 列出所有 Topic（RabbitMQ 返回 Queue 列表） |
| `topicDetail` | `{ "topic": "OrderTopic" }` | Topic 详情（分区/队列数、消息量、配置） |
| `createTopic` | `{ "topic": "NewTopic", ... }` | 创建 Topic/Queue，额外参数随 mqType 变化 |
| `deleteTopic` | `{ "topic": "OldTopic" }` | 删除 Topic/Queue |

**消费组管理**

| action | params | 说明 |
|---|---|---|
| `listConsumerGroups` | - | 列出所有消费组 |
| `consumerProgress` | `{ "group": "order-service" }` | 消费进度（offset/lag 或 unacked/ready） |
| `resetOffset` | `{ "group": "order-service", "topic": "OrderTopic", "timestamp": 1725753600000 }` | 重置消费位点（Kafka/RocketMQ），RabbitMQ 为 purge queue |

#### MQ 特有 action

**RabbitMQ 独有**

| action | params | 说明 |
|---|---|---|
| `listExchanges` | - | 列出所有 Exchange |
| `listBindings` | `{ "exchange": "amq.direct" }` | Exchange 的绑定关系 |
| `createExchange` | `{ "exchange": "my-exchange", "type": "direct", "durable": true }` | 创建 Exchange |
| `deleteExchange` | `{ "exchange": "my-exchange" }` | 删除 Exchange |
| `createBinding` | `{ "exchange": "my-exchange", "queue": "my-queue", "routingKey": "order.created" }` | 创建绑定 |

**Kafka 独有**

| action | params | 说明 |
|---|---|---|
| `topicPartitions` | `{ "topic": "OrderTopic" }` | 分区详情（Leader、ISR、Offset） |

#### 成功响应 (HTTP 200)

```json
{
  "ok": true,
  "data": {
    "result": {
      "topics": [
        { "name": "OrderTopic", "partitions": 8, "messageCount": 125000 },
        { "name": "PaymentTopic", "partitions": 4, "messageCount": 56000 }
      ]
    },
    "duration": 45
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `data.result` | `object` | action 对应的返回数据，结构随 action 和 mqType 变化 |
| `data.duration` | `number` | 执行耗时，毫秒 |

### 消息操作

```
POST /api/mq/{mqType}/message
```

覆盖消息发送和消息查询。

#### 请求体

```json
{
  "connection": {
    "brokers": "127.0.0.1:9092"
  },
  "action": "send",
  "params": {
    "topic": "OrderTopic",
    "key": "order-001",
    "value": "{\"orderId\":\"order-001\",\"amount\":99.9}",
    "partition": 0
  },
  "timeout": 10000
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | 同上 |
| `action` | `string` | 是 | 操作类型 |
| `params` | `object` | 是 | action 对应的参数 |
| `timeout` | `number` | 否 | 超时（毫秒），默认 10000 |

#### action 列表

| action | 通用 params | MQ 特有 params | 说明 |
|---|---|---|---|
| `send` | `topic`, `key`, `value` | Kafka: `partition`, `headers`; RocketMQ: `tag`; RabbitMQ: `exchange`, `routingKey` | 发送消息 |
| `queryByOffset` | `topic`, `partition`, `offset`, `count` | - | 按 offset 查询（Kafka/RocketMQ） |
| `queryByTime` | `topic`, `begin`, `end`, `maxCount` | - | 按时间范围查询 |
| `queryById` | `msgId` | - | 按消息 ID 查询（RocketMQ） |
| `queryByKey` | `topic`, `key`, `maxCount` | - | 按 Key 查询（RocketMQ） |
| `peek` | `topic`, `count` | RabbitMQ: `queue`; Kafka: `partition` | 预览最新消息（不消费） |

#### 成功响应 -- 发送

```json
{
  "ok": true,
  "data": {
    "result": {
      "topic": "OrderTopic",
      "partition": 3,
      "offset": 1024
    },
    "duration": 8
  }
}
```

#### 成功响应 -- 查询

```json
{
  "ok": true,
  "data": {
    "result": {
      "messages": [
        {
          "topic": "OrderTopic",
          "partition": 3,
          "offset": 1024,
          "key": "order-001",
          "value": "{\"orderId\":\"order-001\",\"amount\":99.9}",
          "timestamp": 1725753612345,
          "headers": {}
        }
      ],
      "totalFound": 1
    },
    "duration": 15
  }
}
```

消息体统一以字符串形式返回。各 MQ 的原生字段映射：

| 通用字段 | Kafka | RabbitMQ | RocketMQ |
|---|---|---|---|
| `topic` | topic | queue | topic |
| `partition` | partition | - | queueId |
| `offset` | offset | - | queueOffset |
| `key` | key | routing_key | keys |
| `value` | value | payload | body |
| `timestamp` | timestamp | timestamp | bornTimestamp |
| `headers` | headers | headers | properties |
| `tag` | - | - | tag |

#### 错误响应

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败 |
| `UNSUPPORTED_MQ` | 400 | 不支持的 mqType |
| `CONNECTION_ERROR` | 400 | 连接失败 |
| `QUERY_ERROR` | 400 | 操作执行错误（Topic 不存在、权限不足等） |
| `QUERY_TIMEOUT` | 408 | 操作超时 |
| `UNAUTHORIZED` | 401 | DBX Token 无效 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 |

## 使用示例

### Kafka -- 查看 Topic 列表

```bash
curl -X POST http://127.0.0.1:3901/api/mq/kafka/admin \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "brokers": "127.0.0.1:9092" },
    "action": "listTopics"
  }'
```

### Kafka -- 发送消息

```bash
curl -X POST http://127.0.0.1:3901/api/mq/kafka/message \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "brokers": "127.0.0.1:9092" },
    "action": "send",
    "params": { "topic": "OrderTopic", "key": "order-001", "value": "{\"orderId\":\"order-001\"}" }
  }'
```

### RabbitMQ -- 查看 Queue 列表

```bash
curl -X POST http://127.0.0.1:3901/api/mq/rabbitmq/admin \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "http://127.0.0.1:15672", "username": "guest", "password": "guest" },
    "action": "listTopics"
  }'
```

### RabbitMQ -- 查看 Exchange 列表

```bash
curl -X POST http://127.0.0.1:3901/api/mq/rabbitmq/admin \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "http://127.0.0.1:15672", "username": "guest", "password": "guest" },
    "action": "listExchanges"
  }'
```

### RocketMQ -- 查看消费进度

```bash
curl -X POST http://127.0.0.1:3901/api/mq/rocketmq/admin \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "namesrvAddr": "127.0.0.1:9876" },
    "action": "consumerProgress",
    "params": { "group": "order-service" }
  }'
```

### RocketMQ -- 按 Key 查询消息

```bash
curl -X POST http://127.0.0.1:3901/api/mq/rocketmq/message \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "namesrvAddr": "127.0.0.1:9876" },
    "action": "queryByKey",
    "params": { "topic": "OrderTopic", "key": "order-001", "maxCount": 10 }
  }'
```

## 安全边界

| 边界 | 行为 |
|---|---|
| 认证 | Bearer Token 校验 |
| 参数校验 | zod 按 mqType 校验连接参数、action 白名单、params 按 action 校验 |
| 操作超时 | 默认 10 秒，上限 60 秒 |
| 危险操作 | 不拦截 deleteTopic / resetOffset / purge 等，由客户端策略控制 |
| 日志脱敏 | 不记录密码 / accessKey / secretKey；消息体日志可配置截断 |

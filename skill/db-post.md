# db-post Agent Skill

db-post 是一个数据库代理网关，将数据库协议转换为 HTTP API。所有操作通过 curl 调用，所有接口均为 POST 方法，请求体 JSON，响应统一 `{ ok, data/error }` 结构。

## 连接信息

```
Base URL: http://localhost:3901
Token: 通过环境变量 $DBX_TOKEN 获取
```

所有请求必须携带：
```
-H "Authorization: Bearer $DBX_TOKEN"
-H "Content-Type: application/json"
```

## 接口总览

| 路径 | 用途 |
|---|---|
| `POST /api/sql/{dbType}` | 关系型数据库（postgres/mysql/mssql） |
| `POST /api/redis/command` | Redis |
| `POST /api/mongodb/command` | MongoDB |
| `POST /api/neo4j/cypher` | Neo4j |
| `POST /api/elasticsearch/request` | Elasticsearch |
| `POST /api/hbase/action` | HBase |
| `POST /api/milvus/action` | Milvus |
| `POST /api/mq/{mqType}/admin` | 消息队列管理（kafka/rabbitmq/rocketmq） |
| `POST /api/mq/{mqType}/message` | 消息队列消息 |
| `GET /api/health` | 健康检查（无需 Token） |

## 统一响应格式

成功：
```json
{ "ok": true, "data": { ... } }
```

失败：
```json
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "描述", "duration": 12 } }
```

错误码：`VALIDATION_ERROR`(400) / `UNSUPPORTED_TYPE`(400) / `CONNECTION_ERROR`(400) / `QUERY_ERROR`(400) / `QUERY_TIMEOUT`(408) / `UNAUTHORIZED`(401) / `INTERNAL_ERROR`(500)

---

## 关系型数据库

### PostgreSQL

```bash
curl -s -X POST http://localhost:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"host":"127.0.0.1","port":5432,"database":"postgres","user":"postgres","password":"postgres"},
    "sql": "SELECT * FROM users LIMIT 10"
  }'
```

### MySQL

```bash
curl -s -X POST http://localhost:3901/api/sql/mysql \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"host":"127.0.0.1","port":3306,"database":"mydb","user":"root","password":"root"},
    "sql": "SELECT * FROM users LIMIT 10"
  }'
```

### SQL Server

```bash
curl -s -X POST http://localhost:3901/api/sql/mssql \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"host":"127.0.0.1","port":1433,"database":"master","user":"sa","password":"password","trustServerCertificate":true},
    "sql": "SELECT TOP 10 * FROM users"
  }'
```

### 可选参数

| 字段 | 默认值 | 说明 |
|---|---|---|
| `timeout` | 30000 | 查询超时（毫秒），最大 300000 |
| `maxRows` | 500 | 最大返回行数，最大 10000。仅对 SELECT 生效 |

### 连接参数

**PostgreSQL**: `host`(必填), `port`(5432), `database`(必填), `user`(必填), `password`, `ssl`(false)

**MySQL**: `host`(必填), `port`(3306), `database`(必填), `user`(必填), `password`, `charset`(utf8mb4)

**SQL Server**: `host`(必填), `port`(1433), `database`(必填), `user`(必填), `password`, `encrypt`(false), `trustServerCertificate`(true), `instanceName`

### 响应字段

```json
{
  "ok": true,
  "data": {
    "columns": [{"name": "id", "dataType": "integer"}],
    "rows": [{"id": 1, "name": "Alice"}],
    "rowCount": 1,
    "totalFetched": 1,
    "truncated": false,
    "duration": 12,
    "command": "SELECT"
  }
}
```

---

## Redis

```bash
curl -s -X POST http://localhost:3901/api/redis/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"host":"127.0.0.1","port":6379,"db":0},
    "command": "GET",
    "args": ["user:1001"]
  }'
```

连接参数：`host`(必填), `port`(6379), `password`, `db`(0), `tls`(false), `username`(default)

请求字段：`command`(必填，大小写不敏感), `args`(参数数组), `timeout`(5000，最大30000)

常用命令示例：
```
GET key              -> "command":"GET", "args":["key"]
SET key value EX 60  -> "command":"SET", "args":["key","value","EX",60]
HGETALL key          -> "command":"HGETALL", "args":["key"]
SCAN 0 MATCH * COUNT 100 -> "command":"SCAN", "args":[0,"MATCH","*","COUNT",100]
INFO server          -> "command":"INFO", "args":["server"]
PING                 -> "command":"PING"
```

响应中 `data.type` 标明返回值类型：`string` / `integer` / `array` / `null` / `status`

---

## MongoDB

```bash
curl -s -X POST http://localhost:3901/api/mongodb/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"url":"mongodb://127.0.0.1:27017","database":"mydb"},
    "command": {"find":"users","filter":{"status":"active"},"limit":10}
  }'
```

连接参数：`url`(必填), `database`(必填), `username`, `password`, `authSource`(admin)

`command` 是 MongoDB 原生命令对象，直接传给 `db.runCommand()`。常用命令：
```
查询:       {"find":"集合名","filter":{条件},"sort":{排序},"limit":10}
插入:       {"insert":"集合名","documents":[{文档}]}
聚合:       {"aggregate":"集合名","pipeline":[阶段],"cursor":{}}
列出集合:   {"listCollections":1}
列出数据库: {"listDatabases":1}  (需要 database 设为 admin)
连接测试:   {"ping":1}
```

---

## Neo4j

```bash
curl -s -X POST http://localhost:3901/api/neo4j/cypher \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"url":"bolt://127.0.0.1:7687","username":"neo4j","password":"password"},
    "cypher": "MATCH (u:User) RETURN u.name, u.age LIMIT 10"
  }'
```

连接参数：`url`(必填，bolt://), `username`(必填), `password`(必填), `database`(neo4j)

支持参数化查询避免注入：
```json
{
  "cypher": "MATCH (u:User) WHERE u.age > $minAge RETURN u",
  "params": {"minAge": 18}
}
```

---

## Elasticsearch

```bash
curl -s -X POST http://localhost:3901/api/elasticsearch/request \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"url":"http://127.0.0.1:9200"},
    "method": "POST",
    "path": "/my-index/_search",
    "body": {"query":{"match_all":{}},"size":5}
  }'
```

连接参数：`url`(必填), `username`, `password`, `apiKey`(与用户名密码二选一)

请求字段：`method`(GET/POST/PUT/DELETE/HEAD), `path`(ES REST 路径), `body`(请求体), `timeout`(30000)

常用路径：
```
搜索:       POST /索引名/_search
索引列表:   GET /_cat/indices?format=json
Mapping:    GET /索引名/_mapping
创建索引:   PUT /索引名
集群健康:   GET /_cluster/health
```

---

## HBase

```bash
curl -s -X POST http://localhost:3901/api/hbase/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"restUrl":"http://127.0.0.1:8080"},
    "action": "scan",
    "params": {"table":"user_info","startRow":"user_001","stopRow":"user_100","limit":50}
  }'
```

连接参数：`restUrl`(必填，HBase REST Gateway 地址), `namespace`(default)

action 列表：

| action | params | 说明 |
|---|---|---|
| `listTables` | - | 列出所有表 |
| `tableSchema` | `table` | 表结构 |
| `get` | `table`, `rowKey`, `columns`(可选) | 按 RowKey 读取 |
| `scan` | `table`, `startRow`, `stopRow`, `columns`, `limit` | 范围扫描 |
| `put` | `table`, `rowKey`, `cells:[{column,value}]` | 写入 |
| `delete` | `table`, `rowKey`, `columns`(可选) | 删除 |
| `clusterStatus` | - | 集群状态 |

---

## Milvus

```bash
curl -s -X POST http://localhost:3901/api/milvus/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"address":"127.0.0.1:19530"},
    "action": "search",
    "params": {"collection":"articles","vector":[0.1,0.2,0.3,0.4],"topK":5,"outputFields":["title"]}
  }'
```

连接参数：`address`(必填，host:port), `database`(default), `token`, `username`, `password`

action 列表：

| action | 核心 params | 说明 |
|---|---|---|
| `listCollections` | - | 列出 Collection |
| `describeCollection` | `collection` | Collection 详情 |
| `search` | `collection`, `vector`, `topK`, `outputFields`, `filter` | 向量搜索 |
| `query` | `collection`, `filter`, `outputFields`, `limit` | 标量查询 |
| `insert` | `collection`, `data:[{字段:值}]` | 插入 |
| `delete` | `collection`, `filter` | 删除 |
| `listDatabases` | - | 列出数据库 |

---

## 消息队列

### 管理操作

```bash
curl -s -X POST http://localhost:3901/api/mq/kafka/admin \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"brokers":"127.0.0.1:9092"},
    "action": "listTopics"
  }'
```

### 发送消息

```bash
curl -s -X POST http://localhost:3901/api/mq/kafka/message \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"brokers":"127.0.0.1:9092"},
    "action": "send",
    "params": {"topic":"OrderTopic","key":"order-001","value":"{\"id\":1}"}
  }'
```

### 连接参数

**Kafka**: `brokers`(必填，逗号分隔), `sasl`({mechanism,username,password}), `ssl`(false)

**RabbitMQ**: `url`(必填，Management API 地址), `username`(必填), `password`(必填), `vhost`(/)

**RocketMQ**: `namesrvAddr`(必填，分号分隔), `accessKey`, `secretKey`

### 通用 admin action

| action | params | 说明 |
|---|---|---|
| `clusterInfo` | - | 集群信息 |
| `listTopics` | - | Topic/Queue 列表 |
| `topicDetail` | `topic` | Topic 详情 |
| `listConsumerGroups` | - | 消费组列表 |
| `consumerProgress` | `group` | 消费进度和积压 |
| `createTopic` | `topic` | 创建 Topic |
| `deleteTopic` | `topic` | 删除 Topic |

### RabbitMQ 独有 admin action

`listExchanges`, `createExchange`({exchange,type,durable}), `deleteExchange`({exchange}), `listBindings`({exchange}), `createBinding`({exchange,queue,routingKey})

### message action

| action | params | 说明 |
|---|---|---|
| `send` | `topic`, `key`, `value` | 发送消息。Kafka 可加 `partition`/`headers`，RocketMQ 可加 `tag`，RabbitMQ 可加 `exchange`/`routingKey` |
| `peek` | `topic`, `count` | 预览最新消息 |
| `queryByOffset` | `topic`, `partition`, `offset`, `count` | 按 offset 查询 |
| `queryByTime` | `topic`, `begin`, `end`, `maxCount` | 按时间查询 |

---

## 实用技巧

### SQL 中有单引号的处理

用 heredoc 或临时文件避免 shell 转义问题：

```bash
# 方法 1：用临时文件
cat > /tmp/query.json << 'EOF'
{
  "connection": {"host":"127.0.0.1","port":5432,"database":"postgres","user":"postgres","password":"postgres"},
  "sql": "SELECT * FROM users WHERE name = 'Alice'"
}
EOF
curl -s -X POST http://localhost:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d @/tmp/query.json
```

### 格式化输出

```bash
# 配合 jq 使用
curl -s ... | jq .

# 只看数据行
curl -s ... | jq '.data.rows'

# 只看第一行
curl -s ... | jq '.data.rows[0]'

# 检查是否成功
curl -s ... | jq '.ok'
```

### 测试连接

```bash
# PostgreSQL
curl -s -X POST http://localhost:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" -H "Content-Type: application/json" \
  -d '{"connection":{"host":"127.0.0.1","port":5432,"database":"postgres","user":"postgres","password":"postgres"},"sql":"SELECT 1"}'

# Redis
curl -s -X POST http://localhost:3901/api/redis/command \
  -H "Authorization: Bearer $DBX_TOKEN" -H "Content-Type: application/json" \
  -d '{"connection":{"host":"127.0.0.1","port":6379},"command":"PING"}'

# MongoDB
curl -s -X POST http://localhost:3901/api/mongodb/command \
  -H "Authorization: Bearer $DBX_TOKEN" -H "Content-Type: application/json" \
  -d '{"connection":{"url":"mongodb://127.0.0.1:27017","database":"admin"},"command":{"ping":1}}'

# 健康检查（无需 Token）
curl -s http://localhost:3901/api/health | jq .
```

# Neo4j API

## 要求

- **无状态**：每次请求自带连接信息，服务端不维护会话和事务状态
- **通用性**：一个接口覆盖所有操作，Cypher 查询语言即通用协议
- **统一响应格式**：与关系型数据库 API 共用 `ok` / `error` 外层结构
- **Agent 友好**：错误码稳定、响应结构可预测

## 支持的类型

| dbType | 数据库 | 后端驱动 | 说明 |
|---|---|---|---|
| `neo4j` | Neo4j | `neo4j-driver` | 含 Memgraph 等兼容 Bolt 协议的实现 |

## 设计思路

Neo4j 的 **Cypher** 查询语言就是通用接口，等同于关系型数据库中 SQL 的角色。所有操作（节点/关系 CRUD、路径查询、图算法、索引管理、约束管理）都通过 Cypher 语句完成。

常见操作对应的 Cypher：
- 查询节点 = `MATCH (u:User) WHERE u.age > 18 RETURN u LIMIT 10`
- 创建关系 = `MATCH (a:User {id: 1}), (b:User {id: 2}) CREATE (a)-[:FOLLOWS]->(b)`
- 路径查询 = `MATCH path = shortestPath((a:User {id: 1})-[*]-(b:User {id: 2})) RETURN path`
- 创建索引 = `CREATE INDEX FOR (u:User) ON (u.email)`
- 查看标签 = `CALL db.labels()`
- 查看关系类型 = `CALL db.relationshipTypes()`
- 数据库信息 = `CALL dbms.components()`

Service 的职责：接收 Cypher + 连接信息 -> 连接 Neo4j -> 执行 -> 返回结果 -> 断开。与关系型数据库 API 的模式完全一致。

## 接口定义

### 执行 Cypher

```
POST /api/neo4j/cypher
```

#### 认证

```
Authorization: Bearer <DBX_TOKEN>
Content-Type: application/json
```

#### 请求体

```json
{
  "connection": {
    "url": "bolt://127.0.0.1:7687",
    "username": "neo4j",
    "password": "password",
    "database": "neo4j"
  },
  "cypher": "MATCH (u:User) WHERE u.age > $minAge RETURN u.name, u.age LIMIT 10",
  "params": {
    "minAge": 18
  },
  "timeout": 30000
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | Neo4j 连接参数 |
| `cypher` | `string` | 是 | Cypher 查询语句 |
| `params` | `object` | 否 | Cypher 参数化查询的参数，默认 `{}` |
| `timeout` | `number` | 否 | 超时（毫秒），默认 30000，最大 300000 |

Cypher 支持参数化查询（`$paramName`），`params` 字段用于安全传参，避免拼接注入。

#### 连接参数

```json
{
  "url": "bolt://127.0.0.1:7687",
  "username": "neo4j",
  "password": "password",
  "database": "neo4j"
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `url` | `string` | 是 | Bolt 协议地址，支持 `bolt://`、`neo4j://`、`bolt+s://`、`neo4j+s://` |
| `username` | `string` | 是 | - |
| `password` | `string` | 是 | - |
| `database` | `string` | 否 | `neo4j`，目标数据库名（4.0+ 支持多数据库） |

#### 成功响应 (HTTP 200)

```json
{
  "ok": true,
  "data": {
    "columns": ["u.name", "u.age"],
    "rows": [
      { "u.name": "Alice", "u.age": 25 },
      { "u.name": "Bob", "u.age": 30 }
    ],
    "rowCount": 2,
    "duration": 15,
    "counters": {
      "nodesCreated": 0,
      "relationshipsCreated": 0,
      "propertiesSet": 0
    }
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `data.columns` | `string[]` | 返回列名列表 |
| `data.rows` | `Record<string, unknown>[]` | 结果行，key-value 对象数组 |
| `data.rowCount` | `number` | 返回行数 |
| `data.duration` | `number` | 执行耗时，毫秒 |
| `data.counters` | `object?` | 写操作计数器（节点创建数、关系创建数、属性设置数等），只读查询可能不返回 |

图数据的特殊类型（Node、Relationship、Path）序列化为 JSON 对象：

```json
{
  "node": { "_id": 42, "_labels": ["User"], "name": "Alice", "age": 25 },
  "rel": { "_id": 100, "_type": "FOLLOWS", "_startId": 42, "_endId": 43, "since": "2024-01" },
  "path": { "nodes": [...], "relationships": [...] }
}
```

#### 错误响应

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败 |
| `CONNECTION_ERROR` | 400 | 连接 Neo4j 失败 |
| `QUERY_ERROR` | 400 | Cypher 执行错误（语法错误、约束冲突等） |
| `QUERY_TIMEOUT` | 408 | 查询超时 |
| `UNAUTHORIZED` | 401 | DBX Token 无效 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 |

## 使用示例

### 查询节点

```bash
curl -X POST http://127.0.0.1:3901/api/neo4j/cypher \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "bolt://127.0.0.1:7687", "username": "neo4j", "password": "password" },
    "cypher": "MATCH (u:User) RETURN u.name, u.age LIMIT 10"
  }'
```

### 创建节点和关系

```bash
curl -X POST http://127.0.0.1:3901/api/neo4j/cypher \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "bolt://127.0.0.1:7687", "username": "neo4j", "password": "password" },
    "cypher": "CREATE (a:User {name: $name, age: $age})-[:FOLLOWS]->(b:User {name: $friend}) RETURN a, b",
    "params": { "name": "Alice", "age": 25, "friend": "Bob" }
  }'
```

### 路径查询

```bash
curl -X POST http://127.0.0.1:3901/api/neo4j/cypher \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "bolt://127.0.0.1:7687", "username": "neo4j", "password": "password" },
    "cypher": "MATCH path = shortestPath((a:User {name: $from})-[*..6]-(b:User {name: $to})) RETURN path",
    "params": { "from": "Alice", "to": "Charlie" }
  }'
```

### 查看所有标签

```bash
curl -X POST http://127.0.0.1:3901/api/neo4j/cypher \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "bolt://127.0.0.1:7687", "username": "neo4j", "password": "password" },
    "cypher": "CALL db.labels() YIELD label RETURN label"
  }'
```

### 测试连接

```bash
curl -X POST http://127.0.0.1:3901/api/neo4j/cypher \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "url": "bolt://127.0.0.1:7687", "username": "neo4j", "password": "password" },
    "cypher": "RETURN 1"
  }'
```

## 安全边界

| 边界 | 行为 |
|---|---|
| 认证 | Bearer Token 校验 |
| 参数校验 | zod 校验连接参数和 cypher 非空 |
| 连接超时 | 默认 5 秒 |
| 查询超时 | 默认 30 秒，上限 5 分钟 |
| 参数化查询 | 提供 `params` 字段支持安全传参 |
| 危险操作 | 不拦截 DELETE / DETACH DELETE / DROP 等，由客户端策略控制 |
| 日志脱敏 | 不记录密码；Cypher 日志可配置截断 |

# HBase API

## 要求

- **无状态**：每次请求自带连接信息，服务端不维护 HBase 连接和 Scanner 状态
- **通用性**：一个接口覆盖所有操作，通过 action 枚举收敛
- **统一响应格式**：与关系型数据库 API 共用 `ok` / `error` 外层结构
- **Agent 友好**：错误码稳定、响应结构可预测

## 支持的类型

| dbType | 数据库 | 后端驱动 | 说明 |
|---|---|---|---|
| `hbase` | Apache HBase | HBase REST API 代理 | 通过 HBase REST Gateway（Stargate）访问 |

## 设计思路

HBase 没有 SQL（除非用 Phoenix），也没有像 Redis 那样的统一命令协议。但 HBase 提供了 REST Gateway，暴露了完整的 HTTP API。

DBX 采用与 Elasticsearch 相同的策略：**代理 HBase REST API**。HBase REST 本身就是通用接口，所有操作（表管理、数据读写、扫描）都有对应的 REST 端点。

但 HBase REST API 的路径和请求格式不够直观（依赖 Accept/Content-Type 协商、Base64 编码等），所以 DBX 不做 ES 那种纯透传，而是提供一个 action 化的接口，Service 内部翻译为 REST 调用。

## 接口定义

### 执行操作

```
POST /api/hbase/action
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
    "restUrl": "http://127.0.0.1:8080"
  },
  "action": "scan",
  "params": {
    "table": "user_info",
    "startRow": "user_001",
    "stopRow": "user_100",
    "columns": ["info:name", "info:age"],
    "limit": 50
  },
  "timeout": 30000
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | `object` | 是 | HBase 连接参数 |
| `action` | `string` | 是 | 操作类型，见下方 action 列表 |
| `params` | `object` | 否 | action 对应的参数，默认 `{}` |
| `timeout` | `number` | 否 | 超时（毫秒），默认 30000，最大 300000 |

#### 连接参数

```json
{
  "restUrl": "http://127.0.0.1:8080",
  "namespace": "default"
}
```

| 字段 | 类型 | 必填 | 默认值 |
|---|---|---|---|
| `restUrl` | `string` | 是 | HBase REST Gateway 地址 |
| `namespace` | `string` | 否 | `default` |

#### action 列表

**集群与表管理**

| action | params | 说明 |
|---|---|---|
| `clusterStatus` | - | 集群状态（RegionServer 列表、存活状态） |
| `listTables` | - | 列出所有表 |
| `tableSchema` | `{ "table": "user_info" }` | 表结构（列族、属性） |
| `createTable` | `{ "table": "new_table", "columnFamilies": [{ "name": "cf1", "maxVersions": 3 }] }` | 创建表 |
| `deleteTable` | `{ "table": "old_table" }` | 删除表（需先 disable） |
| `enableTable` | `{ "table": "my_table" }` | 启用表 |
| `disableTable` | `{ "table": "my_table" }` | 禁用表 |
| `listNamespaces` | - | 列出所有命名空间 |

**数据读写**

| action | params | 说明 |
|---|---|---|
| `get` | `{ "table": "user_info", "rowKey": "user_001", "columns": ["info:name"] }` | 按 RowKey 读取单行 |
| `scan` | `{ "table": "user_info", "startRow": "a", "stopRow": "z", "columns": [...], "limit": 100 }` | 范围扫描 |
| `put` | `{ "table": "user_info", "rowKey": "user_001", "cells": [{ "column": "info:name", "value": "Alice" }] }` | 写入/更新单元格 |
| `delete` | `{ "table": "user_info", "rowKey": "user_001", "columns": ["info:name"] }` | 删除单元格或整行 |

#### 成功响应 (HTTP 200)

**scan 结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "rows": [
        {
          "rowKey": "user_001",
          "cells": [
            { "column": "info:name", "value": "Alice", "timestamp": 1725753612345 },
            { "column": "info:age", "value": "25", "timestamp": 1725753612345 }
          ]
        },
        {
          "rowKey": "user_002",
          "cells": [
            { "column": "info:name", "value": "Bob", "timestamp": 1725753600000 }
          ]
        }
      ],
      "totalRows": 2,
      "truncated": false
    },
    "duration": 45
  }
}
```

**get 结果**

```json
{
  "ok": true,
  "data": {
    "result": {
      "rowKey": "user_001",
      "cells": [
        { "column": "info:name", "value": "Alice", "timestamp": 1725753612345 },
        { "column": "info:age", "value": "25", "timestamp": 1725753612345 }
      ]
    },
    "duration": 3
  }
}
```

**put/delete 结果**

```json
{
  "ok": true,
  "data": {
    "result": { "success": true },
    "duration": 5
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `data.result` | `object` | action 对应的返回数据 |
| `data.duration` | `number` | 执行耗时，毫秒 |

HBase 存储的值是字节数组，Service 统一以 UTF-8 字符串返回。二进制数据以 Base64 编码返回并标记 `"encoding": "base64"`。

#### 错误响应

| code | HTTP 状态码 | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 参数校验失败 |
| `CONNECTION_ERROR` | 400 | 连接 HBase REST Gateway 失败 |
| `QUERY_ERROR` | 400 | 操作执行错误（表不存在、列族不存在等） |
| `QUERY_TIMEOUT` | 408 | 操作超时 |
| `UNAUTHORIZED` | 401 | DBX Token 无效 |
| `INTERNAL_ERROR` | 500 | 服务端内部错误 |

## 使用示例

### 列出所有表

```bash
curl -X POST http://127.0.0.1:3901/api/hbase/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "restUrl": "http://127.0.0.1:8080" },
    "action": "listTables"
  }'
```

### 按 RowKey 读取

```bash
curl -X POST http://127.0.0.1:3901/api/hbase/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "restUrl": "http://127.0.0.1:8080" },
    "action": "get",
    "params": { "table": "user_info", "rowKey": "user_001" }
  }'
```

### 范围扫描

```bash
curl -X POST http://127.0.0.1:3901/api/hbase/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "restUrl": "http://127.0.0.1:8080" },
    "action": "scan",
    "params": { "table": "user_info", "startRow": "user_001", "stopRow": "user_100", "limit": 50 }
  }'
```

### 写入数据

```bash
curl -X POST http://127.0.0.1:3901/api/hbase/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "restUrl": "http://127.0.0.1:8080" },
    "action": "put",
    "params": {
      "table": "user_info",
      "rowKey": "user_003",
      "cells": [
        { "column": "info:name", "value": "Charlie" },
        { "column": "info:age", "value": "28" }
      ]
    }
  }'
```

### 测试连接

```bash
curl -X POST http://127.0.0.1:3901/api/hbase/action \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": { "restUrl": "http://127.0.0.1:8080" },
    "action": "clusterStatus"
  }'
```

## 安全边界

| 边界 | 行为 |
|---|---|
| 认证 | Bearer Token 校验 |
| 参数校验 | zod 校验连接参数、action 白名单、params 按 action 校验 |
| 连接超时 | 默认 5 秒 |
| 操作超时 | 默认 30 秒，上限 5 分钟 |
| scan 行数限制 | 默认 500 行，可通过 `params.limit` 调整，上限 10000 |
| 危险操作 | 不拦截 deleteTable / delete，由客户端策略控制 |
| 日志脱敏 | 请求日志可配置截断 |

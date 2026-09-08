# DBX Service HTTP API

DBX Service 将数据库原生协议转换为 HTTP。该 API 是 Agent 的第一等接口，也是 Web 客户端访问数据库的统一入口。

> 当前文档描述源码已经实现的行为。CLI 统一启动、机器可读契约、完整请求校验、审计和生产安全加固仍在规划中。

## 基本信息

| 项 | 当前值 |
|---|---|
| Base URL | `http://localhost:3901` |
| 健康检查 | `GET /api/health` |
| SQL 入口 | `POST /api/{dbType}/sql` |
| 认证方式 | `Authorization: Bearer <token>` |
| 支持数据库 | `postgres`、`mysql`、`sqlite`、`mssql`、`oracle` |
| 端口环境变量 | `PORT`，默认 `3901` |
| Token 环境变量 | `DBX_TOKEN`，当前默认 `dbx` |

默认 Token 仅适用于本地开发。生产环境必须显式设置高强度 `DBX_TOKEN`，并通过受控内网、VPN、SSH 隧道或 TLS 反向代理访问。

## 健康检查

```http
GET /api/health
```

无需认证。成功响应：

```json
{
  "ok": true,
  "version": "0.1.0"
}
```

## 执行 SQL

```http
POST /api/{dbType}/sql
```

每次请求携带数据库连接信息和 SQL。Service 建立数据库连接、执行 SQL、返回结果并关闭连接。

### Path 参数

| 参数 | 值 |
|---|---|
| `dbType` | `postgres`、`mysql`、`sqlite`、`mssql`、`oracle` |

### Headers

| Header | 必填 | 值 |
|---|---|---|
| `Authorization` | 是 | `Bearer <DBX_TOKEN>` |
| `Content-Type` | 是 | `application/json` |
### 请求体

```json
{
  "connection": {
    "host": "127.0.0.1",
    "port": 5432,
    "database": "postgres",
    "user": "postgres",
    "password": "<password>"
  },
  "sql": "SELECT 1"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `connection` | object | 是 | 与 `dbType` 对应的连接参数 |
| `sql` | string | 是 | 原样发送给数据库驱动的 SQL |

当前连接参数：

| dbType | 必填字段 | 可选字段 |
|---|---|---|
| `postgres` | `host`、`port`、`database`、`user`、`password` | - |
| `mysql` | `host`、`port`、`database`、`user`、`password` | `charset` |
| `sqlite` | `path` | `mode`: `readonly`、`readwrite`、`memory` |
| `mssql` | `host`、`port`、`database`、`user`、`password` | `encrypt`、`trustServerCertificate`、`instanceName` |
| `oracle` | `user`、`password` | `connectString`，或 `host`、`port` 与 `serviceName`/`sid` |

当前路由仅检查 `connection` 和 `sql` 是否存在，尚未使用 zod 严格校验各数据库字段。调用方必须按上表传递正确参数。

### 成功响应

```json
{
  "columns": [
    { "name": "value", "dataType": "23" }
  ],
  "rows": [
    { "value": 1 }
  ],
  "rowCount": 1,
  "command": "SELECT",
  "totalFetched": 1,
  "truncated": false,
  "duration": 12
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `columns` | `{ name: string, dataType: string }[]` | 统一列信息，`dataType` 的具体值由数据库驱动决定 |
| `rows` | `object[]` | 返回行，最多 500 行 |
| `rowCount` | number | 数据库报告的影响行数或返回行数 |
| `command` | string，可选 | 数据库命令类型；当前主要由 PostgreSQL 返回 |
| `totalFetched` | number | driver 获取到的结果行数 |
| `truncated` | boolean | 是否截断到 500 行 |
| `duration` | number | 执行耗时，单位毫秒 |
| `message` | string，可选 | 截断或 DML 影响行数等说明 |

不同数据库驱动对 `rowCount`、`totalFetched` 和 `dataType` 的底层语义存在差异。Agent 应以字段契约处理结果，不应假设 PostgreSQL OID 或特定数据库类型名称。

### 错误响应

不支持的数据库类型，HTTP 400：

```json
{
  "error": {
    "code": "UNSUPPORTED_DB",
    "message": "不支持的数据库类型: redis"
  }
}
```

缺少参数，HTTP 400：

```json
{
  "error": "缺少 connection 或 sql 参数"
}
```

查询或连接失败，HTTP 400：

```json
{
  "error": {
    "code": "QUERY_ERROR",
    "message": "数据库返回的错误信息",
    "detail": "数据库返回的错误信息"
  },
  "duration": 12
}
```

认证失败，HTTP 401：

```json
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "认证失败，请重新登录"
  }
}
```

当前缺少完全统一的错误结构：参数错误仍使用字符串 `error`。Agent 在契约统一前需要同时处理字符串和对象两种形式。
## Agent 调用示例

```bash
curl -X POST http://127.0.0.1:3901/api/postgres/sql \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {
      "host": "127.0.0.1",
      "port": 5432,
      "database": "postgres",
      "user": "postgres",
      "password": "<password>"
    },
    "sql": "SELECT current_database() AS database_name"
  }'
```

Agent 调用规则：

- 先调用 `/api/health` 判断网关是否可用。
- 明确选择 `dbType`，不要调用兼容路由推断数据库类型。
- 将非 2xx 响应作为失败处理，并记录 HTTP 状态码、错误码和 `duration`。
- `truncated: true` 时不得把结果当作完整数据集。
- Web SQL Guard 不参与 Agent 请求；危险 SQL 必须由 Agent 自身授权和执行策略控制。
- 不在日志、提示词或错误上报中输出 Token 和数据库密码。

## 当前行为边界

- 每次请求新建数据库连接，执行完成后关闭，不使用共享连接池。
- 所有 driver 最多返回 500 行；部分 driver 仍可能先在内存中读取更多行再截断。
- PostgreSQL 和 SQL Server 已配置约 5 秒连接超时、30 秒查询超时；其他 driver 的超时能力尚未完全统一。
- Service 当前使用开放 CORS。
- Service 当前会记录数据库目标、用户和 SQL 前 100 个字符，不应直接暴露在共享日志环境。
- Service 不执行 Web SQL Guard，不自动阻止 `DELETE`、`UPDATE`、`DROP` 或 `TRUNCATE`。
- Service 不保存项目、连接和查询历史；调用方每次提交连接信息。

## 兼容路由

```http
POST /api/sql
```

该路由仅兼容旧 PostgreSQL 客户端，不属于新 Agent 契约。新调用必须使用 `POST /api/postgres/sql`，兼容路由将在 CLI 与 Web 完成迁移后删除。

## 生产暴露要求

当前 Service 尚未达到可直接暴露到不可信网络的安全基线。生产使用至少满足：

- 显式设置高强度 `DBX_TOKEN`，禁止默认值。
- 默认只监听回环或受控内网地址。
- 跨网络访问使用 TLS 反向代理、VPN 或 SSH 隧道。
- 数据库账户遵循最小权限，读场景使用只读账户。
- 收紧 CORS，关闭或脱敏 SQL 日志。
- 在网关或上游实施并发、速率、请求体和访问来源限制。
- 明确审计、日志保留和凭据轮换策略。

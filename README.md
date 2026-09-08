# DBX - 网络隔离环境的数据库远程操作入口

DBX 面向生产环境和网络隔离场景。在能够访问数据库的服务器上通过 CLI 启动 DBX，将数据库协议转换为受控 HTTP API，并同时提供 Web 页面：Agent 直接调用 API，人类通过浏览器操作。

产品以 Linux 为首要运行平台，同时保持 macOS、Windows 跨平台兼容。数据库 TCP 端口无需暴露给远端调用方。

## 产品定位

- **CLI-first**：安装、配置、启动、停止、状态、日志和升级均通过 `dbx` 命令完成。
- **Agent-first**：HTTP API 是第一等产品接口，契约必须稳定、可发现、可自动化。
- **Web-assisted**：需要 UI 时只提供 Web，服务于人类浏览、查询和确认操作。
- **生产环境优先**：默认考虑鉴权、最小暴露、超时、结果限制、审计与凭据安全。
- **Linux 优先、跨平台支持**：优先保证 Linux 服务器部署，再验证 macOS 和 Windows。

## 目标架构

```
远端 Agent / 自动化程序 ─────── HTTP API ───────┐
                                                │
远端人类用户 ─────────────── Web 页面 ──────────┤
                                                ▼
                                  ┌────────────────────────┐
                                  │ DBX CLI 启动的本地网关  │
                                  │                        │
                                  │ Service：鉴权与协议桥接 │
                                  │ Web：人类操作界面       │
                                  └───────────┬────────────┘
                                              │ 数据库原生协议
                                              ▼
                                  PostgreSQL / MySQL / SQLite
                                  SQL Server / Oracle
```

核心链路是 `CLI → HTTP 网关 → 数据库`。Web 是 HTTP API 的人类客户端，不是系统运行入口；Agent 不依赖 Web、浏览器状态或前端 adapter。

## 目标 CLI 形态

以下命令是产品目标，当前尚未全部实现：

```bash
# 在数据库可达的服务器上启动 API 与 Web
DBX_TOKEN='<strong-token>' dbx serve --host 127.0.0.1 --port 3901

# 查看运行状态和日志
dbx status
dbx logs

# 停止服务
dbx stop
```

对外访问应通过受控内网、VPN、SSH 隧道或带 TLS 的反向代理开放。生产环境禁止使用默认 Token，禁止直接暴露数据库 TCP 端口。

## HTTP API

当前统一 SQL 执行入口：

```text
POST /api/{dbType}/sql
```

`dbType` 支持 `postgres`、`mysql`、`sqlite`、`mssql`、`oracle`。请求需携带 `Authorization: Bearer <token>`，详细契约见 [`service/API.md`](service/API.md)。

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
    "sql": "SELECT 1"
  }'
```

## 模块职责

```
dbx/
├── cli/       # 产品入口：进程生命周期、配置、状态和日志
├── service/   # Hono HTTP API：鉴权、请求边界、数据库协议桥接
├── web/       # Next.js Web 客户端：面向人类的操作界面
├── docker/    # 本地数据库开发环境
└── docs/      # 架构、协议和需求文档
```

- `cli/` 不实现数据库业务，通过统一契约启动和管理 Service/Web。
- `service/` 不保存用户项目和查询历史，只提供 Agent 与 Web 共用的数据库能力。
- `web/` 可使用 localStorage / IndexedDB 保存人类用户的连接、历史和界面偏好。
- 数据库差异在 Service driver 与 Web adapter/dialect 中隔离。

## 当前状态

已具备：

- Service 已提供五种数据库的 `POST /api/{dbType}/sql` 和健康检查。
- Web 已具备连接管理、对象浏览、SQL 编辑、查询历史和结果导出等能力。
- Service 与 Web 当前仍需分别启动。

尚未完成：

- 现有 CLI 是早期客户端，接口已失配，尚不能作为 Service/Web 启动器。
- 缺少 Linux 安装包、统一配置、进程管理、日志管理和跨平台验证。
- Agent API 还需补齐请求校验、统一错误、能力发现、审计及生产安全边界。

当前首要工作是重构 CLI，使其成为唯一部署与运行入口，而不是继续扩展旧 CLI 客户端命令。

## 开发

当前开发模式仍需分别启动：

```bash
cd service && pnpm install && pnpm dev
cd web && pnpm install && pnpm dev
```

Service 默认监听 `http://localhost:3901`，Web 默认访问 `http://localhost:5000`。生产部署方式以 CLI 集成完成后的文档为准。

## License

MIT

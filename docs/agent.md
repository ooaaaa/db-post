# DBX 项目设计与迭代指南

> 本文定义当前产品方向、工程边界与迭代优先级。实现状态以源码为准；产品入口与使用方式以 `README.md` 为准；HTTP 契约以 `service/API.md` 为准。

## 1. 产品定位

DBX 是面向生产环境和网络隔离场景的数据库远程操作入口。它部署在能够访问数据库的服务器上，由 CLI 启动并管理，将数据库原生协议转换为受控 HTTP API，同时提供 Web 页面。

优先级固定如下：

1. Agent 用户优先，人类用户第二。
2. HTTP API 优先，Web UI 第二。
3. CLI 是唯一部署与运行入口。
4. Linux 是首要运行平台，同时保持 macOS、Windows 兼容。
5. 需要 UI 时只提供 Web，不开发桌面客户端。

核心场景：

- Agent 在无法直连数据库 TCP 的网络中，通过 DBX HTTP API 查询或维护数据库。
- 人类通过同一 DBX 实例提供的 Web 页面远程排查和操作数据库。
- 数据库端口只对 DBX 所在服务器可达，不向远端用户暴露。
- DBX 通过受控内网、VPN、SSH 隧道或 TLS 反向代理对外提供访问。

非目标：

- 不把 Service 演变为项目、连接、历史等业务数据的持久化后端。
- 不恢复旧 CLI 所依赖的 `/api/projects`、`/api/connections`、`/api/query` 等接口。
- 不开发 Electron 或其他桌面客户端。
- 不把网络隔离当作鉴权、最小权限和审计的替代品。

## 2. 总体架构

```mermaid
flowchart LR
    Agent[Agent / 自动化程序] -->|HTTP API| Gateway[DBX 网关]
    Human[人类用户] -->|Web| Gateway
    CLI[DBX CLI] -->|启动与管理| Gateway
    Gateway --> Service[Hono Service]
    Gateway --> Web[Next.js Web]
    Service --> Driver[DbDriver]
    Driver --> PG[(PostgreSQL)]
    Driver --> MY[(MySQL)]
    Driver --> SQ[(SQLite)]
    Driver --> MS[(SQL Server)]
    Driver --> OR[(Oracle)]
```
### CLI

`cli/` 是产品主入口，负责配置解析、Service/Web 生命周期、端口与监听地址、状态、日志、信号处理和发行。目标命令至少包括：

- `dbx serve`：启动 API 与 Web。
- `dbx status`：查看进程和健康状态。
- `dbx logs`：查看运行日志。
- `dbx stop`：安全停止实例。

CLI 不实现数据库 driver、元数据查询或 SQL 方言逻辑。当前 CLI 仍是失配的早期 HTTP 客户端，上述目标命令尚未完成。

### HTTP API

HTTP API 是 Agent 的第一等接口，也是 Web 的统一后端。当前主入口为 `POST /api/{dbType}/sql`，数据库标识固定为 `postgres`、`mysql`、`sqlite`、`mssql`、`oracle`。

API 必须具备稳定请求/响应、能力发现、统一错误码、鉴权、请求校验、超时、结果限制和可审计性。Agent 不得依赖 Web adapter、浏览器状态或前端 SQL Guard。

### Service

`service/` 是无业务状态的数据库协议桥接层，负责：

- Bearer Token 鉴权。
- 按数据库类型校验连接参数与 SQL 请求。
- 调用独立 `DbDriver` 建立数据库连接并执行。
- 统一查询结果和错误响应。
- 执行连接超时、查询超时、结果限制和敏感日志边界。

Service 不保存连接、项目、查询历史和界面偏好。

### Web

`web/` 是人类操作客户端，负责连接管理、对象浏览、SQL 编辑、结果展示、历史、收藏、导出和确认交互。Web 通过与 Agent 相同的 HTTP API 访问数据库。

`web/src/lib/adapters/` 继续隔离元数据与方言差异；localStorage / IndexedDB 只保存 Web 客户端状态，不构成 Agent API 契约。

## 3. 设计原则

1. **CLI-first**：最终用户不需要进入源码目录分别启动 Service/Web。
2. **API-first**：任何核心数据库能力必须先定义可自动化的 HTTP 契约。
3. **Agent-first**：错误、能力和执行结果必须结构化，不能只通过页面文案表达。
4. **Web-assisted**：Web 提供人类交互，不成为 Agent 调用链路的前置依赖。
5. **Linux-first**：先保证 Linux 服务器安装、运行、信号和日志行为，再验证其他平台。
6. **数据库不暴露**：远端只访问 DBX HTTP 入口，不直接连接数据库 TCP。
7. **Service 无业务状态**：不持久化项目、连接或历史，但必须承担公共执行边界。
8. **实现隔离**：Service 通过 driver 隔离协议，Web 通过 adapter/dialect 隔离元数据和方言。
9. **安全分层**：Web SQL Guard 只防人类误操作；Agent 使用自身策略；Service 执行所有客户端共有的强制边界。
10. **目标与现状分离**：文档不得把尚未实现的 CLI、发行或安全能力描述为已可用。

## 4. 工程约束

- CLI、Service、Web 必须共享数据库标识和 HTTP 契约，禁止三套不兼容模型。
- Service driver 只实现数据库连接和 `execute()`，请求体由路由层使用 zod 按 dbType 校验。
- 统一成功响应至少包含 `columns`、`rows`、`rowCount`、`totalFetched`、`truncated`、`duration`。
- 统一错误响应必须包含稳定 `code` 和可理解 `message`，不得依赖数据库原始字符串判断类型。
- 生产模式禁止默认 Token，远程明文 HTTP 只能运行在可信隧道内。
- 日志禁止输出密码、Token 和完整连接串；SQL 日志需支持关闭或脱敏。
- Web UI 组件只依赖 `DatabaseAdapter`，禁止直接导入具体数据库 adapter。
- SQL 方言通过 `SqlDialect` 获取，禁止在组件中硬编码引用、分页和类型转换语法。
- 新能力先明确 CLI 行为、Agent API、Web 行为、失败方式和验收条件，再开始实现。

## 5. 当前能力基线

已实现：

- 五种数据库的 Service driver 与 Web adapter：PostgreSQL、MySQL、SQLite、SQL Server、Oracle。
- `POST /api/{dbType}/sql`、Bearer Token 鉴权和 `/api/health`。
- Web 连接管理、对象浏览、SQL 编辑、查询历史、收藏和结果导出。
- Web SQL Guard 与 localStorage / IndexedDB 客户端状态。

尚未收敛：

- CLI 仍调用已不存在的旧 API，不能启动或管理 Service/Web。
- 仓库缺少统一根构建、Linux 发行包、配置目录、PID/信号和日志管理。
- Service 使用默认 Token、开放 CORS，且会记录 SQL；不满足生产暴露要求。
- Service 请求校验、统一错误、取消、能力发现和审计尚不完整。
- README 以外仍有早期 Web-first 历史文档，必须保持归档标识。
- 五库代码已存在，但缺少足够契约测试、真实数据库验证和支持矩阵。
## 6. 迭代路线

### P0：CLI 产品入口

- [ ] 删除或重做旧 CLI 客户端命令，建立 `serve/status/logs/stop`。
- [ ] 建立根级 pnpm workspace 和统一构建、开发、打包命令。
- [ ] CLI 统一管理 Service/Web 子进程、端口、监听地址、Token 和退出信号。
- [ ] 定义 Linux 配置、数据、日志和 PID 目录；封装 macOS/Windows 差异。
- [ ] 提供 Linux 优先的可安装产物，并完成最小跨平台验证。

### P0：Agent API 生产基线

- [ ] 使用 zod 按 dbType 校验请求。
- [ ] 统一成功、错误和健康/能力发现契约。
- [ ] 生产模式强制自定义 Token，收紧监听地址和 CORS。
- [ ] 完成超时、取消、最大结果集、并发限制和敏感日志策略。
- [ ] 提供 OpenAPI 或等价机器可读契约及 Agent 调用示例。

### P1：Web 集成

- [ ] 由 CLI 启动并暴露 Web，不要求用户单独进入 `web/` 执行命令。
- [ ] Web 只调用公开 HTTP 契约，不依赖 Service 内部实现。
- [ ] 保持连接、历史和偏好为浏览器本地数据，并明确凭据风险。
- [ ] 建立 Agent API 与 Web 核心流程的端到端验证。

### P2：生产运维

- [ ] TLS 反向代理、VPN 和 SSH 隧道部署说明。
- [ ] 结构化审计日志、指标、诊断和日志轮转。
- [ ] 最小权限数据库账户与只读模式指导。
- [ ] 升级、回滚、配置迁移和兼容性策略。

## 7. 完成标准

功能完成必须同时满足：

- 可通过 CLI 部署或管理，不引入新的手工启动主链路。
- Agent 能仅依据 HTTP 契约完成调用，Web 不是必需条件。
- Web 如需该能力，只通过公开 API 和 adapter/dialect 使用。
- Linux 行为已验证，平台差异有明确边界。
- 鉴权、凭据、超时、结果集、日志和危险操作边界已处理。
- 相关 TypeScript、lint、build 与目标测试通过。
- 文档明确区分已实现能力和规划能力。

## 8. 当前开发优先级

第一优先级是把 CLI 重构为统一启动与运维入口，并同步建立 Agent API 的生产安全基线。完成前不继续扩展旧 CLI 命令，不新增数据库类型，也不把仅存在于 Web 的交互能力视为 Agent 已可用能力。

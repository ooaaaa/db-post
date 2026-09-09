# db-post

网络隔离环境的数据库远程操作入口。在能够访问数据库的服务器上通过 CLI 启动本地网关，将数据库原生协议转换为受控 HTTP API。Agent 通过 curl 调用 API，人类通过 Web 页面操作。

```
远端 Agent / 自动化脚本 ──── curl ──── HTTP API ────┐
                                                     │
远端人类用户 ──── 浏览器 ──── Web UI ───────────────┤
                                                     ▼
                                       ┌──────────────────────┐
                                       │  db-post 本地网关     │
                                       │  鉴权 · 协议桥接      │
                                       └──────────┬───────────┘
                                                  │ 原生协议
                                    ┌─────────────┼─────────────┐
                                    ▼             ▼             ▼
                              PostgreSQL       MySQL        更多数据库
                                Redis        MongoDB       消息队列
```

数据库 TCP 端口不暴露给远端调用方，所有访问经过 db-post 的 HTTP 入口。

## 设计原则

- **CLI-first**：安装、启动、停止、配置和升级统一通过 `db-post` 命令完成
- **Agent-first**：HTTP API 是第一等接口，稳定、可发现、可自动化；Agent 用 curl 直接调用
- **Web-assisted**：Web UI 是 HTTP API 的人类客户端，服务于浏览和确认操作（尚未实现）
- **生产安全**：默认强 Token、最小监听、超时、结果限制、审计
- **Linux 优先**：首要保证 Linux 服务器部署，同时支持 macOS 和 Windows

## 项目结构

```
db-post/
├── package.json   # 发布入口（name: db-post, bin: db-post）
├── service/       # 源码（CLI + HTTP API）
│   ├── src/
│   │   ├── index.ts           # 入口：CLI 参数解析 + 服务启动
│   │   ├── routes/            # HTTP 路由
│   │   ├── drivers/           # 数据库/中间件驱动
│   │   ├── middleware/        # 鉴权等中间件
│   │   └── lib/               # 工具函数（banner、隧道、网络）
│   ├── tsconfig.json          # 编译配置，outDir → 根目录 dist/
│   └── package.json           # 开发依赖（private，不发布）
├── dist/          # 构建产物（npm publish 打包此目录）
├── web/           # Web UI（Next.js，独立包，尚未集成）
├── docker/        # 本地开发用数据库容器
├── docs/          # 架构和协议文档
├── skill/         # Agent Skill 文档
└── install.sh     # 一键安装脚本
```

根目录 `package.json` 是唯一发布入口。源码在 `service/src/`，构建产物输出到根 `dist/`，`npm publish` 在根目录执行。

## 快速开始

### 安装

```bash
# 一键安装（Linux / macOS，自动安装 Node.js）
curl -fsSL https://raw.githubusercontent.com/user/db-post/main/install.sh | sh

# 或手动安装（需要 Node.js >= 20）
npm install -g db-post
```

### 启动

```bash
# 设置 Token 并启动（生产环境禁止使用默认 Token）
DBX_TOKEN='your-strong-token' db-post

# 指定端口
PORT=8080 DBX_TOKEN='your-token' db-post

# 关闭 cloudflared 隧道
DBX_TUNNEL=0 DBX_TOKEN='your-token' db-post
```

默认监听 `http://localhost:3901`。

### Agent 调用示例

```bash
# PostgreSQL 查询
curl -s -X POST http://localhost:3901/api/sql/postgres \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "connection": {"host":"127.0.0.1","port":5432,"database":"postgres","user":"postgres","password":"postgres"},
    "sql": "SELECT * FROM users LIMIT 10"
  }'

# Redis
curl -s -X POST http://localhost:3901/api/redis/command \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"connection":{"host":"127.0.0.1","port":6379},"command":"PING"}'

# 健康检查（无需 Token）
curl -s http://localhost:3901/api/health | jq .
```

## 支持的数据源

| 类型 | 接口 | 状态 |
|---|---|---|
| PostgreSQL | `POST /api/sql/postgres` | 已实现 |
| MySQL | `POST /api/sql/mysql` | 已实现 |
| SQL Server | `POST /api/sql/mssql` | 已实现 |
| SQLite | `POST /api/sql/sqlite` | 已实现 |
| Oracle | `POST /api/sql/oracle` | 已实现 |
| Redis | `POST /api/redis/command` | 已实现 |
| MongoDB | `POST /api/mongodb/command` | 已实现 |
| Neo4j | `POST /api/neo4j/cypher` | 已实现 |
| Elasticsearch | `POST /api/elasticsearch/request` | 已实现 |
| HBase | `POST /api/hbase/action` | 已实现 |
| Milvus | `POST /api/milvus/action` | 已实现 |
| Kafka | `POST /api/mq/kafka/{admin,message}` | 已实现 |
| RabbitMQ | `POST /api/mq/rabbitmq/{admin,message}` | 已实现 |
| RocketMQ | `POST /api/mq/rocketmq/{admin,message}` | 已实现 |

完整 API 文档见 [service/API.md](service/API.md)，Agent Skill 文档见 [skill/db-post.md](skill/db-post.md)。

## 开发

```bash
# 启动本地数据库（按需选择）
cd docker/postgres && docker compose up -d
cd docker/mysql && docker compose up -d

# 安装依赖（在 service 目录）
cd service && pnpm install

# 启动 Service 开发模式（在根目录或 service 目录均可）
pnpm dev          # 根目录
cd service && pnpm dev  # service 目录

# 构建（产物输出到根目录 dist/）
pnpm build

# 打包预览
npm pack --dry-run
```

## 路线图

- [ ] CLI 子命令：`db-post serve`、`db-post status`、`db-post stop`、`db-post logs`
- [ ] 统一配置文件和环境变量管理
- [ ] npm 发布和 `install.sh` 验证
- [ ] Web UI 集成（由 CLI 统一启动）
- [ ] Linux 安装包（deb/rpm/apk）
- [ ] 审计日志和操作记录
- [ ] TLS 支持

## License

MIT

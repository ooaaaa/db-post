# db-post

面向网络隔离环境的数据库 HTTP 网关。服务端部署在能够访问数据库的服务器上；Agent 加载对应 Skill 后调用 HTTP API；人类通过 Web 页面使用同一套 API。

![db-post 架构图](docs/架构图.svg)

## 快速开始

### 服务端

在能够访问目标数据库的 Linux 或 macOS 服务器上安装（需要 Node.js >= 22.5.0，脚本会自动安装）：

```bash
curl -fsSL https://raw.githubusercontent.com/ooaaaa/db-post/main/install.sh | sh
```

没有 `curl` 时先按系统安装：

```bash
# Debian / Ubuntu
sudo apt-get update && sudo apt-get install -y curl

# CentOS / RHEL / Rocky Linux / AlmaLinux
sudo dnf install -y curl

# 旧版 CentOS / RHEL
sudo yum install -y curl

# Alpine Linux
sudo apk add curl

# Arch Linux
sudo pacman -Sy --noconfirm curl

# openSUSE
sudo zypper install -y curl
```

安装脚本会依次完成：系统检测、镜像源探测（自动选择最快的国内外镜像）、基础工具安装、Node.js 安装、`db-post` 安装和 cloudflared 安装（用于临时公网穿透）。系统包使用临时镜像配置，不改写服务器原有软件源。

设置 Token 并启动：

```bash
DBX_TOKEN='your-strong-token' db-post
```

关闭临时公网穿透：

```bash
DBX_TUNNEL=0 DBX_TOKEN='your-strong-token' db-post
```

验证服务：

```bash
curl -fsS http://localhost:3901/api/health
```

服务默认监听 `http://localhost:3901`，可通过 `PORT` 修改端口。

环境变量：

| 变量 | 说明 | 默认值 |
|---|---|---|
| `PORT` | 监听端口 | `3901` |
| `DBX_TOKEN` | 访问 Token | `dbx`（仅限开发） |
| `DBX_TUNNEL` | 是否启用 cloudflared 临时穿透 | `1`（启用），设置 `0` 或 `false` 关闭 |

启动后会检测 cloudflared 并尝试建立临时隧道，获取一个 `*.trycloudflare.com` 公网域名。启动信息会展示本机、内网和公网访问地址。

### Agent

从当前项目的 [`skill/`](skill/README.md) 目录下载目标数据库对应的 Skill，安装到 Agent 的 Skill 目录即可。

首次使用时，Skill 会依次询问网关地址、Token 和数据库连接信息，然后调用 API，无需提前配置环境变量。

### Web

Web 是面向人类的 API 客户端，基于 Next.js 构建，提供 SQL 编辑器、数据表格、连接管理、查询历史等功能。用户在浏览器中配置网关地址、Token 和数据库连接后即可操作数据。

Web 当前尚未集成到 CLI 安装包，需独立启动：

```bash
cd web
pnpm install
pnpm dev
```

访问 `http://localhost:3333`。完整 HTTP 接口见 [API 文档](service/API.md)。

## 支持的数据源

| 类型 | 数据源 | API 路径 | Skill |
|---|---|---|---|
| 关系型数据库 | PostgreSQL、MySQL、SQLite、SQL Server、Oracle | `POST /api/sql/{dbType}` | [`db-post-sql`](skill/db-post-sql/SKILL.md) |
| 缓存 | Redis | `POST /api/redis/command` | [`db-post-redis`](skill/db-post-redis/SKILL.md) |
| 文档数据库 | MongoDB | `POST /api/mongodb/command` | [`db-post-mongodb`](skill/db-post-mongodb/SKILL.md) |
| 图数据库 | Neo4j | `POST /api/neo4j/cypher` | [`db-post-neo4j`](skill/db-post-neo4j/SKILL.md) |
| 搜索引擎 | Elasticsearch | `POST /api/elasticsearch/request` | [`db-post-elasticsearch`](skill/db-post-elasticsearch/SKILL.md) |
| 宽表数据库 | HBase | `POST /api/hbase/action` | [`db-post-hbase`](skill/db-post-hbase/SKILL.md) |
| 向量数据库 | Milvus | `POST /api/milvus/action` | [`db-post-milvus`](skill/db-post-milvus/SKILL.md) |
| 消息队列 | Kafka、RabbitMQ、RocketMQ | `POST /api/mq/{mqType}/admin` | [`db-post-mq`](skill/db-post-mq/SKILL.md) |

所有接口使用统一响应结构：成功 `{ "ok": true, "data": ... }`，失败 `{ "ok": false, "error": { "code": "...", "message": "..." } }`。

## 实现原理

`db-post` 在能够访问数据库的服务器上运行，将数据库原生协议转换为统一 HTTP API。Agent 和 Web 只连接网关，数据库端口无需暴露给客户端。

一次请求依次经过 Token 鉴权（恒定时间比较）、参数校验、超时控制和结果限制，再由对应驱动转换为数据库原生协议。数据库差异封装在驱动内部，客户端只依赖稳定的 HTTP 契约。SQL 查询默认 30 秒超时、最多返回 500 行，均可通过请求参数 `timeout` 和 `maxRows` 调整。

生产环境应使用强 Token，并通过受控内网、VPN、SSH 隧道或 TLS 反向代理开放网关。连接信息、历史和偏好保存在客户端，服务端不持久化用户业务数据。

## 本地开发

源码位于 `service/src/`，构建产物输出到根目录 `dist/`：

```bash
# 安装依赖（根目录）
pnpm install

# 开发模式（热重载）
pnpm dev

# 构建
pnpm build
```

本地数据库使用 `docker/` 下的 compose 文件启动（PostgreSQL、MySQL、MongoDB、Kafka、Elasticsearch、HBase、Milvus、SQL Server）。

项目采用 MIT License。

## 参与共建

欢迎补充数据库驱动、完善 Skill、改进 Web 页面或修正文档。提交前请确保变更职责单一、接口保持兼容，并通过相关构建检查。

1. Fork 本仓库并创建功能分支
2. 完成修改和本地验证
3. 提交清晰的 Commit
4. 发起 Pull Request，说明变更目的、实现方式和验证结果

发现问题或有新数据源需求，也可以先提交 Issue 讨论。
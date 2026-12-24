# db-post

面向网络隔离环境的数据库 HTTP 网关。服务端部署在能够访问数据库的服务器上；Agent 加载对应 Skill 后调用 HTTP API；人类通过 Web 页面使用同一套 API。

![db-post 架构图](docs/design/架构图.svg)

## 快速开始

### 服务端

在能够访问目标数据库的 Linux 或 macOS 服务器上执行（最小化镜像也可以，脚本会自行安装 curl、tar、Node.js）：

```bash
curl -fsSL https://raw.githubusercontent.com/ooaaaa/db-post/main/install.sh | sh
```

脚本会依次完成：系统检测、镜像源探测（自动选择最快的国内外镜像）、基础工具安装、Node.js 安装、`db-post` 安装、cloudflared 安装（用于临时公网穿透）。系统包使用临时镜像配置，不改写服务器原有软件源。安装完成后：

1. 生成一个临时 Token，写入 `~/.dbx/env.sh` 和 `~/.dbx/token`
2. 后台启动服务，并通过 cloudflared 建立临时公网穿透
3. 输出启动结果：

```text
=========================================
  db-post 启动成功
=========================================
  Token     : 3f2a1c...（自动生成的临时 Token）
  本机访问  : http://localhost:3901/api
  内网访问  : http://172.17.0.2:3901/api
  公网访问  : https://xxxx.trycloudflare.com/api
  健康检查  : http://localhost:3901/api/health
-----------------------------------------
  服务日志  : ~/.dbx/db-post.log
  停止服务  : kill $(cat ~/.dbx/db-post.pid)
  卸载服务  : sh install.sh uninstall
  环境变量  : source ~/.dbx/env.sh
=========================================
```

安装过程写入 `~/.dbx/install.log`。脚本失败时会输出失败阶段、退出码、日志位置和日志末尾；需要每条命令的执行过程时加 `DBX_DEBUG=1`：

```bash
DBX_DEBUG=1 sh install.sh
```

只安装、不自动启动：

```bash
DBX_AUTOSTART=0 sh install.sh
```

手动启动、指定自己的 Token 或关闭穿透：

```bash
source ~/.dbx/env.sh

# 使用自定义 Token 启动
DBX_TOKEN='your-strong-token' db-post

# 关闭临时公网穿透
DBX_TUNNEL=0 DBX_TOKEN='your-strong-token' db-post
```

卸载（在 `install.sh` 所在目录执行）：

```bash
sh install.sh uninstall
```

脚本会停止 db-post 与 cloudflared 隧道进程、卸载全局 npm 包 `db-post`、删除 `~/.dbx`（含 Token、日志与自建数据）。删除前会请求确认，非交互环境需加 `DBX_YES=1`；自定义安装目录用 `DBX_HOME=/opt/dbx sh install.sh uninstall`。脚本不改动 shell 配置，如果曾自行添加 `source ~/.dbx/env.sh`，需要手动删除。

验证服务：

```bash
curl -fsS http://localhost:3901/api/health
```

服务默认监听 `http://localhost:3901`，可通过 `PORT` 修改端口。

环境变量：

| 变量 | 说明 | 默认值 |
|---|---|---|
| `PORT` | 监听端口 | `3901`（被占用时自动尝试 3902–3910） |
| `DBX_TOKEN` | 访问 Token，必填；未设置时服务拒绝启动，首尾空白会自动去除 | 无默认值（安装脚本自动生成临时 Token） |
| `DBX_TUNNEL` | 是否启用 cloudflared 临时穿透 | `1`（启用），设置 `0` 或 `false` 关闭 |
| `DBX_AUTOSTART` | 安装完成后是否自动启动 | `1`（启用），设置 `0` 只安装 |
| `DBX_DEBUG` | 是否输出命令执行跟踪 | `0` |
| `DBX_TRUST_PROXY` | 设为 `1` 时始终信任反代透传的来源 IP 头；隧道模式下仅在直连对端为回环地址时信任 | `0`（关闭） |

启动后会检测 cloudflared 并尝试建立临时隧道，获取一个 `*.trycloudflare.com` 公网域名。启动信息会展示本机、内网和公网访问地址。若服务器或容器网络访问不了 Cloudflare（如受限的内网环境），穿透会失败，脚本仍会完成安装并输出本机与内网地址。`DBX_TOKEN` 必须显式设置，未设置时服务拒绝启动并提示生成命令：`DBX_TOKEN=$(openssl rand -hex 16) db-post`。

### Agent

从当前项目下载 [`skill/db-post`](skill/db-post/SKILL.md) 目录，安装到 Agent 的 Skill 目录即可。一个 Skill 覆盖全部数据源，按需读取 `references/` 下对应文件。

Skill 优先读当前目录的 `.db-post.env`（`DB_POST_URL`、`DBX_TOKEN`），没有时再询问网关地址、Token 和数据库连接信息，无需提前配置环境变量。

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

| 类型 | 数据源 | API 路径 | Skill reference |
|---|---|---|---|
| 关系型数据库 | PostgreSQL、MySQL、SQLite、SQL Server、Oracle | `POST /api/sql/{dbType}` | [`references/sql.md`](skill/db-post/references/sql.md) |
| 缓存 | Redis | `POST /api/redis/command` | [`references/redis.md`](skill/db-post/references/redis.md) |
| 文档数据库 | MongoDB | `POST /api/mongodb/command` | [`references/mongodb.md`](skill/db-post/references/mongodb.md) |
| 图数据库 | Neo4j | `POST /api/neo4j/cypher` | [`references/neo4j.md`](skill/db-post/references/neo4j.md) |
| 搜索引擎 | Elasticsearch | `POST /api/elasticsearch/request` | [`references/elasticsearch.md`](skill/db-post/references/elasticsearch.md) |
| 宽表数据库 | HBase | `POST /api/hbase/action` | [`references/hbase.md`](skill/db-post/references/hbase.md) |
| 向量数据库 | Milvus | `POST /api/milvus/action` | [`references/milvus.md`](skill/db-post/references/milvus.md) |
| 消息队列 | Kafka、RabbitMQ、RocketMQ | `POST /api/mq/{mqType}/admin` | [`references/mq.md`](skill/db-post/references/mq.md) |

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

# 单元测试
pnpm test

# 全量测试（单测 + 本地 + 接口级 + 驱动级，未就绪的容器自动跳过）
bash tests/run-all.sh
```

本地数据库统一使用 `docker/<db>/<db>-<version>.yml` 启动，一库一目录、一版本一文件，启动方式与版本清单见 [docker/README.md](docker/README.md)。

项目采用 MIT License。

## 参与共建

欢迎补充数据库驱动、完善 Skill、改进 Web 页面或修正文档。提交前请确保变更职责单一、接口保持兼容，并通过相关构建检查。

1. Fork 本仓库并创建功能分支
2. 完成修改和本地验证
3. 提交清晰的 Commit
4. 发起 Pull Request，说明变更目的、实现方式和验证结果

发现问题或有新数据源需求，也可以先提交 Issue 讨论。
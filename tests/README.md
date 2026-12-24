# 测试

## 目录结构

```
tests/
├── run-all.sh                   # 全量入口：单测 + 本地 + 接口级 + 驱动级
├── local/                       # 本机测试（需 Node.js >= 22）
│   ├── test-local.sh            # 编译、ESM 路径、node:sqlite、基础 API
│   ├── test-sqlite-edge.sh      # SQLite 边界：RETURNING、BLOB、大整数、并发
│   └── concurrent-write.mjs     # 并发写入辅助脚本
├── api/                         # 接口级集成测试（HTTP 契约）
│   ├── run-all.sh               # 按端口可用性自动跳过
│   ├── lib.sh                   # 请求与断言工具
│   └── test-*.sh                # 每个数据源一个脚本
├── integration/                 # 数据库驱动集成测试
│   └── test-drivers.sh
└── install/                     # install.sh 多发行版安装测试
    ├── test-install.sh          # 容器内通用测试脚本
    ├── run-all.sh               # 批量执行入口
    ├── alpine/                  # 每个发行版一个目录，内含 compose.yml
    ├── ubuntu/  debian/  fedora/  rockylinux/  opensuse/  archlinux/
    ├── amazonlinux/
    ├── node-preinstalled/       # 已装 Node.js 22，验证跳过安装分支
    ├── node-outdated/           # 已装 Node.js 20，验证升级分支
    └── alpine-320/              # apk 仅有 Node.js 20，验证回退分支
```

容器共享宿主内核，安装用例的实际差异是发行版、libc 和包管理器，不是内核版本。
依赖容器统一使用 `docker/<db>/<db>-<version>.yml`，不再维护单独的测试 compose。

## 全量入口

```bash
bash tests/run-all.sh
```

按顺序执行单测、类型检查、构建、本地测试、接口级集成、驱动级集成。未就绪的容器套件自动跳过。

## 接口级测试

```bash
bash tests/api/run-all.sh          # 全部，按端口跳过未就绪套件
bash tests/api/test-postgres.sh    # 单个
```

## 本机测试

```bash
bash tests/local/test-local.sh          # 14 项
bash tests/local/test-sqlite-edge.sh    # 19 项
```

## 驱动级集成测试

```bash
# 先按需启动容器，例如：
docker compose -f docker/postgres/postgres-19.0.yml up -d
docker compose -f docker/mysql/mysql-8.4.13.1.yml up -d

bash tests/integration/test-drivers.sh
```

未就绪的服务会自动跳过。Oracle 需要外部实例，设置环境变量后启用：

```bash
DBX_TEST_ORACLE=host:1521/ORCLPDB1 \
DBX_TEST_ORACLE_USER=system \
DBX_TEST_ORACLE_PASS=oracle \
bash tests/integration/test-drivers.sh
```

## 安装测试

```bash
docker compose -f tests/install/alpine/compose.yml run --rm install-test  # 单个
bash tests/install/run-all.sh          # 核心发行版
bash tests/install/run-all.sh --all    # 含边缘场景
```

## 安装用例矩阵

| 用例 | 镜像 | libc | 包管理器 | Node.js 来源 | 状态 |
|---|---|---|---|---|---|
| alpine | alpine:3.21 | musl | apk | apk 仓库 22.x | 28/28 |
| ubuntu | ubuntu:24.04 | glibc | apt | 官方预编译包 | 28/28 |
| debian | debian:12-slim | glibc | apt | 官方预编译包 | 28/28 |
| fedora | fedora:42 | glibc | dnf + fastestmirror | 官方预编译包 | 28/28 |
| rockylinux | rockylinux:9 | glibc | dnf | 官方预编译包 | 28/28 |
| opensuse | opensuse/leap:15.6 | glibc | zypper | 官方预编译包 | 28/28 |
| archlinux | archlinux:base | glibc | pacman | 官方预编译包 | 28/28（amd64 模拟）|
| node-preinstalled | node:22-bookworm-slim | glibc | apt | 复用系统已有 | 28/28 |
| node-outdated | node:20-bookworm-slim | glibc | apt | 触发升级 | 28/28 |
| amazonlinux | amazonlinux:2023 | glibc | dnf | 官方预编译包 | 需 AWS 网络 |
| alpine-320 | alpine:3.20 | musl | apk | 回退分支 | 预期失败 |

Arch 官方镜像只发布 linux/amd64，compose 已指定 `platform: linux/amd64`。

Amazon Linux 2023 的 `cdn.amazonlinux.com` 在非 AWS 网络常无法完成 TLS 握手。

## 驱动测试状态

| 驱动 | 状态 |
|---|---|
| SQLite (node:sqlite) | 通过，含 RETURNING / BLOB / 大整数 / 并发 |
| PostgreSQL | 通过，含 RETURNING / 类型转换 / 错误处理 |
| MySQL | 通过 |
| Redis | 通过 |
| MongoDB | 通过 |
| Elasticsearch | 通过 |
| Neo4j | 通过，含读写与语法错误 |
| oracledb | Thin 模式模块加载已验证，无需 Instant Client；实际连接需外部实例 |
| SQL Server | 未执行，`mcr.microsoft.com` 在国内网络拉取速度不足 |
| HBase / Milvus / Kafka / RabbitMQ / RocketMQ | 未覆盖，需额外中间件实例 |

集成测试合计 33 项通过，2 项跳过（SQL Server、Oracle 实例）。

## 测试脚本覆盖范围

`install/test-install.sh` 在每个容器内验证：安装流程、镜像源探测、Node.js 与 npm 版本、本地 `dist/` 覆盖、服务启动、健康检查与驱动加载、鉴权（无 Token / 错误 Token）、SQLite CRUD、PRAGMA 与 EXPLAIN、只读模式、内存库、`maxRows` 截断、边界语句与错误处理。

`local/test-sqlite-edge.sh` 额外验证：`INSERT/UPDATE/DELETE ... RETURNING`、大整数精度、BLOB base64 序列化、NULL 与浮点、`ATTACH DATABASE`、`VALUES`、并发写入、旧路由兼容、请求体校验、`ping` 接口。

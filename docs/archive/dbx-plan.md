# DBX — PSLoop Spec（历史 Plan，已归档）

> 本文是 Web-first、PostgreSQL 单库阶段的历史计划，不再作为当前需求与实现依据。当前产品基线见 [`../README.md`](../README.md) 和 [`../agent.md`](../agent.md)：CLI 唯一运行入口、Agent-first HTTP API、Web 面向人类、Linux 优先且跨平台。

## 0. 历史目标与总原则

### 项目目标

为开发者提供一个轻量级、开箱即用的数据库管理工具。解决现有工具（DBeaver、Navicat、pgAdmin）过于臃肿或付费的问题，让日常 SQL 查询和表管理变得简单直接。

### 场景

- 本地开发时快速查询和修改数据库
- 远程连接测试/生产数据库做数据排查
- 团队共享连接配置（未来）
- 快速浏览表结构、索引、约束

### 总原则（所有决策的裁判规则）

| 原则 | 说明 |
|------|------|
| **前端实现优先** | 核心业务逻辑全部在前端，后端只做 TCP→HTTP 协议转换 |
| **CLI 优先验证** | 所有功能通过 Playwright E2E 测试验证，自动化优先于人工 |
| **文件优先** | 用户数据存 localStorage，项目配置存文件，不引入后端数据库 |
| **单人可维护** | 架构极简，不引入过重的抽象和框架 |
| **零后端状态** | 后端无状态、无数据库、无缓存，水平扩展无压力 |
| **渐进增强** | 先支持 PostgreSQL 做到极致，再考虑其他数据库 |

### 约束条件

- 团队：单人开发
- 技术栈：已锁定（TypeScript + Next.js + Hono）
- 时间：增量迭代，每轮聚焦 1-2 个功能
- 基础设施：本地 Docker PostgreSQL 开发，无云服务依赖
- 兼容性：现代浏览器（Chrome/Firefox/Safari 最新 2 个版本）

### 非目标（明确不做）

- 不做多数据库类型支持（第一期只 PostgreSQL）
- 不做协作功能（无多用户、无权限管理）
- 不做数据迁移/同步工具
- 不做 ORM 或代码生成
- 不做移动端适配
- 后端不承载任何业务逻辑

---

## 1. 实现方式

### 架构

```
┌─────────────────────────────────────────────┐
│              Web 前端 (Next.js)               │
│                                             │
│  连接管理 / SQL编辑器 / 表管理 / 查询历史     │
│  所有状态存储在 localStorage                  │
└──────────────────┬──────────────────────────┘
                   │ HTTP (POST /api/sql)
                   ▼
┌─────────────────────────────────────────────┐
│         Service (Hono + Node.js)             │
│                                             │
│  唯一职责: SQL 执行桥接（HTTP → TCP）         │
│  无状态 / 无数据库 / 无缓存                   │
└──────────────────┬──────────────────────────┘
                   │ TCP (pg 协议)
                   ▼
┌─────────────────────────────────────────────┐
│            PostgreSQL 数据库                  │
└─────────────────────────────────────────────┘
```

### 技术选型

| 层 | 选型 | 理由 |
|---|---|---|
| 前端框架 | Next.js 16 (App Router) | React 生态、SSR 可选、路由内置 |
| UI 组件 | shadcn/ui + Tailwind CSS | 可定制、无运行时依赖、绿色主题 |
| SQL 编辑器 | CodeMirror 6 | 轻量、扩展性强、原生支持 SQL 语法 |
| HTTP 客户端 | ky | 轻量、类型友好 |
| 后端框架 | Hono | 极简、快、TypeScript 原生 |
| 数据库驱动 | pg (node-postgres) | 成熟稳定、PostgreSQL 专用 |
| 包管理器 | pnpm | 快、节省磁盘 |
| E2E 测试 | Playwright | 跨浏览器、API 强大、可 CI |
| 图标 | Lucide Icons | 统一风格、按需引入 |

### 目录结构

```
dbx/
├── service/           # 后端 — Hono API，仅 SQL 桥接
│   └── src/
│       └── index.ts   # 唯一入口，POST /api/sql
├── web/               # 前端 — 核心功能全部在此
│   ├── src/
│   │   ├── app/       # Next.js 页面
│   │   ├── components/# UI 组件
│   │   └── lib/       # 业务逻辑（API、Store、工具函数）
│   └── e2e/           # Playwright E2E 测试
├── docker/            # 本地开发用 PostgreSQL 容器
├── cli/               # 命令行工具（暂停）
└── docs/              # 文档
```

---

## 2. 设计思想

### 后端极简哲学

后端只做一件事：接收 SQL + 连接信息，通过 TCP 连接数据库执行，返回结果。

- 无认证逻辑（由前端 token 控制）
- 无数据持久化
- 无中间件业务逻辑
- 无 ORM
- 一个文件搞定

### 前端即应用

前端不只是"展示层"，它就是整个应用：
- 连接配置管理 → localStorage
- 查询历史 → localStorage
- 表结构缓存 → 内存
- 用户偏好 → localStorage

这意味着：
- 用户数据完全在本地，隐私安全
- 无网络延迟（连接管理操作）
- 离线也能浏览历史和配置

### UI 设计原则

- 绿色系主色调，克制、清爽、VuePress 风格
- 危险操作用气泡确认（Popover），不用 Dialog
- 密码输入用 PasswordInput 组件（带显隐切换）
- 信息密度适中：开发者工具应该信息丰富但不杂乱

### 验证驱动开发

每个功能都有对应的 Playwright E2E 测试：
- 先写测试用例（定义"什么是对的"）
- 再实现功能
- 测试通过 = 功能交付

验证命令统一：
```bash
cd web && npx playwright test
```

---

## 3. 产品功能清单

### 已完成

| 功能 | 描述 | 验证状态 |
|------|------|---------|
| 项目结构 | service + web 双工程搭建 | 通过 |
| 登录页 | token 认证，localStorage 持久化 | 通过 |
| SQL 执行桥接 | POST /api/sql，连接 PG 执行返回结果 | 通过 |
| 连接管理 | 新建/编辑/删除连接，localStorage 存储 | 通过 |
| 侧边栏对象浏览器 | 树形展示：连接 → 表 → 字段 | 通过 |
| SQL 编辑器 | CodeMirror 6，语法高亮、执行 | 通过 |
| SQL 智能补全 | 关键字 + 表名 + 字段名补全 | E2E 通过 |
| 查询历史 | 侧边抽屉，搜索、回填编辑器 | E2E 通过 |
| 表数据面板 | 点击表名查看数据，分页 | 通过 |
| 连接分组（文件夹） | 拖拽排序、文件夹管理连接 | E2E 通过 |

### 待开发

| 功能 | 描述 | 优先级 |
|------|------|--------|
| 表结构面板 | 查看字段定义、类型、约束、索引 | P0 |
| SQL 格式化 | 一键格式化 SQL（sql-formatter 已安装） | P0 |
| 多 Tab 查询 | 同时打开多个 SQL 编辑器 Tab | P1 |
| 导出功能 | 查询结果导出 CSV / JSON | P1 |
| 表数据编辑 | 直接在表格中编辑单元格（inline edit） | P1 |
| DDL 管理 | 可视化建表、改表、加字段 | P2 |
| 暗色主题 | 跟随系统或手动切换 | P2 |
| 多数据库支持 | MySQL 适配（第二期） | P3 |
| 连接测试 | 新建连接时一键测试连通性 | P1 |
| 快捷键体系 | 常用操作快捷键（执行、格式化、切换面板） | P1 |
| 收藏 SQL | 常用 SQL 片段收藏和管理 | P2 |

---

## 4. 验证体系（PSLoop While 阶段依赖）

### 本地验证脚本

```bash
#!/bin/bash
# verify-local.sh — DBX 本地验证

set -e

echo "=== TypeScript 编译检查 ==="
cd web && npx tsc --noEmit
echo "通过"

echo "=== ESLint 检查 ==="
pnpm lint
echo "通过"

echo "=== Playwright E2E 测试 ==="
npx playwright test
echo "通过"

echo "=== 全部验证通过 ==="
```

### 验证前置条件

```bash
# 1. PostgreSQL 运行中
docker compose -f docker/postgres/compose.yml up -d

# 2. Service 运行中
cd service && pnpm dev &

# 3. Web 运行中
cd web && pnpm dev &
```

### 验证判定标准

| 检查项 | 通过条件 |
|--------|---------|
| TypeScript 编译 | exit code = 0，无 error |
| ESLint | exit code = 0，无 error（warning 可接受） |
| Playwright 测试 | 全部 test case 通过 |
| 构建 | `next build` 成功 |

---

## 5. 环境信息

### 本地开发

| 服务 | 端口 | 启动命令 |
|------|------|----------|
| PostgreSQL | 5432 | `docker compose -f docker/postgres/compose.yml up -d` |
| Service | 3901 | `cd service && pnpm dev` |
| Web | 3333 | `cd web && pnpm dev` |

### 数据库连接

```
host: localhost
port: 5432
user: postgres
password: postgres
database: postgres
```

### 认证

- Token: `dbx`
- 登录后存入 localStorage key: `dbx_token`

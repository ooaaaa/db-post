# PSLoop — AI Progressive Self-Loop

> AI 渐进自循环：计划、构建、验证、纠正，每轮都比上轮更接近目标。

## 一、问题定义

### 核心问题

AI 写代码后，如何自主验证、发现问题、修复问题，形成"写 -> 验 -> 改"的正反馈循环？

### 现状痛点

- AI 生成代码后缺乏自动验证能力，依赖人工逐行 review
- 不同软件形态（CLI / Web / GUI / App）的验证手段碎片化
- 本地开发、测试环境、生产环境的验证链路不连通
- 流程经验散落在个人配置中，无法复制和推广

### 目标

构建一个系统，让 AI 在软件开发过程中具备自闭环迭代能力，减少人类介入频次，同时保证人类对方向的控制权。

---

## 二、解决方案

### 两阶段模型：Plan + Loop

```
Phase 1: Plan（人在回路，对齐一切）
         ↓ 交接物：specs/ + fix_plan.md
Phase 2: Loop（AI 自闭环迭代）
         ↓ 完成后
Phase 3: 人类验收
```

### Phase 1: Plan（人机对齐）

目标：收敛所有不确定性，让 AI 明确知道"什么是对的"。

按顺序解决（前置约束决定后续一切）：

#### 0. 目标与总原则对齐（最高优先级）

在任何具体设计之前，先明确项目的**目标**和**约束条件**。这些是后续所有决策的裁判规则：

- **项目目标**：解决什么问题，为谁创造价值
- **总原则 / 设计哲学**：比如
  - CLI 优先（所有能力先以命令行形态交付，再考虑 GUI）
  - 文件优先（状态存文件系统，不依赖外部服务）
  - 前端实现优先（逻辑尽量在前端，后端极简）
  - 单人可维护（不引入过重的架构）
  - 离线可用 / 零依赖 / 最小权限 ...
- **约束条件**：
  - 预算（时间、人力、资金）
  - 现有基础设施（已有的数据库、已有的部署平台）
  - 团队技能栈（团队熟悉什么语言/框架）
  - 合规要求（数据安全、隐私、审计）
- **非目标（明确不做什么）**：避免 AI 自作主张添加

这些原则一旦锁定，后续的产品设计、技术选型、架构决策都必须服从。AI 在 Loop 阶段遇到岔路口时，回来看这些原则做判断。

#### 1. 产品对齐

AI 生成 HTML 原型 -> 人类审阅交互效果 -> 锁定

#### 2. 技术对齐

基于总原则选择：语言/框架/数据库/缓存/中间件/部署方式 -> 锁定

#### 3. 架构对齐

模块划分、API 契约、数据模型 -> 锁定

#### 4. 验收标准

定义机器可判定的成功条件 -> 锁定

产出物：
```
specs/
├── principles.md        # 目标、总原则、约束条件、非目标
├── ui-prototype/        # HTML 原型（锁定的交互参考）
├── product-spec.md      # 功能需求
├── tech-stack.md        # 技术选型决策
├── architecture.md      # 架构设计
├── api.md               # 接口契约
├── data-model.md        # 数据模型
└── acceptance.md        # 验收标准（机器可判定）
fix_plan.md              # 任务拆解（有序）
PROMPT.md                # 循环 prompt（引用 specs/principles.md 作为决策依据）
```

### Phase 2: Loop（AI 自闭环）

核心循环：

```
loop until fix_plan 全部完成:
    1. Pick：从 fix_plan.md 选取最重要的一个任务
    2. Build：实现代码
    3. Verify：执行验证脚本，收集反馈
    4. 判定：
       - PASS -> 标记完成，更新 fix_plan.md，commit
       - FAIL -> 分析原因，修复，重新 Verify
       - STUCK（同一错误连续 3 次）-> 终止，通知人类
```

关键设计原则：
- 每次迭代只做一件事
- 验证信号必须是机器可判定的（exit code、测试通过数、分数）
- 文件系统就是记忆（fix_plan.md + git log，不依赖对话历史）
- circuit breaker：同一错误连续 3 次必须停下

### 两个核心难点及解法

构建自循环的两个难点，殊途同归，收敛为同一个解法：**All in CLI**。

#### 难点一：产品形态多样（CLI / Web / GUI / App）

不同形态的产品，验证手段看似完全不同。解法：非 CLI 形态通过开源工具/中间层转换为 CLI 调用。

| 产品形态 | 转换工具 | CLI 化后的验证方式 |
|---------|---------|------------------|
| CLI 脚本 | 天然就是 CLI | 直接执行，读 exit code + stdout |
| Web 页面 | Playwright | `npx playwright test`，读测试结果 |
| API 服务 | curl / httpie | `curl -s url \| jq .status`，读响应 |
| GUI 桌面 | osascript / xdotool / Accessibility API | 控件树 dump -> 文本比对 |
| 移动端 | Appium CLI / xcrun simctl / adb | 命令行驱动模拟器，读输出 |

本质：**所有验证最终都是"执行一条命令，读取输出，判断对错"**。

#### 难点二：多环境差异（本地 / 测试 / 生产 / 云服务）

不同环境的观测能力看似需要不同接入方式。解法：所有远程观测能力最终都暴露为 API，API 本质就是 curl，curl 就是 CLI。

| 环境 | 观测需求 | CLI 化方式 |
|------|---------|-----------|
| 本地 | build/lint/test | 直接执行 |
| 测试环境 | 日志 | `kubectl logs` / 云厂商 CLI |
| 测试环境 | 链路追踪 | `curl jaeger-api` / `curl skywalking-graphql` |
| 测试环境 | 数据库状态 | `psql -c "SELECT ..."` |
| 生产环境 | 监控指标 | `curl prometheus/api/v1/query` |
| 生产环境 | 错误追踪 | `sentry-cli issues list` |
| 生产环境 | K8s 状态 | `kubectl get pods` |
| 云服务 | 各厂商能力 | `aliyun` / `aws` / `gcloud` CLI |

本质：**API = curl = CLI。所有远程能力都可以 CLI 化。**

#### 结论

两个难点的解法完全一致：
```
产品多形态 ──→ 中间工具转 CLI ──→ AI 执行命令、读输出、判定
多环境差异 ──→ API/SDK 转 CLI  ──→ AI 执行命令、读输出、判定
```

AI 的验证能力统一为一个接口：**执行 shell 命令，解析文本输出，判断成功/失败**。不需要为每种形态或环境写专门的集成代码。

---

## 三、落地路径

### 为什么不从头造 Agent

| 维度 | 基于现有工具 | 从头造 Agent |
|------|------------|-------------|
| 开发周期 | 天级别 | 月级别 |
| 需要实现 | 编排 + 验证 | 全部（LLM 调用、上下文、文件操作...） |
| 维护成本 | 工具升级免费享受 | 所有 breaking change 自己扛 |

核心判断：问题不在 Agent 框架层，而在**验证链设计**和**流程编排**。

### 为什么不只做 Skill / 插件

| 问题 | 说明 |
|------|------|
| 不可复制 | 配置散落在各工具私有格式里，换工具换人就要重配 |
| 不可移植 | 逻辑绑死在某个供应商的扩展机制里 |
| 无法循环 | Skill 没有 loop 语义，控制不了自主迭代 |

### 最终方案：Skill 做 Plan，CLI 做 Loop

```
┌─────────────────────────────────────────┐
│  Skill / 文档（Plan 阶段）                │
│  - 交互式引导对齐                         │
│  - 生成标准化 specs/ 目录                 │
└────────────────────┬────────────────────┘
                     │ 交接物：specs/ + fix_plan.md
                     ▼
┌─────────────────────────────────────────┐
│  CLI 编排（基于 OpenCode，Loop 阶段）      │
│  - 复用 OpenCode 的 Agent 能力            │
│  - 你只写：循环控制 + 验证脚本 + 终止策略  │
└─────────────────────────────────────────┘
```

### 分步实施

| 阶段 | 做什么 | 工具 |
|------|--------|------|
| MVP | 用 Skill/文档 跑通 Plan，手动跑 Loop | Kiro Skill + 手动验证 |
| V1 | bash wrapper 实现自动 Loop | OpenCode + bash 脚本 |
| V2 | 验证层丰富（Playwright / 远程环境） | verify 脚本集合 |
| V3 | 产品化 CLI，团队可安装使用 | fork OpenCode 或独立 CLI |

---

## 四、产品化路径

### 产品定位

**PSLoop** — AI Progressive Self-Loop

一个独立的 CLI 编排工具，标准化 AI 开发的渐进自循环流程。TypeScript 实现。

不是 Agent 框架（不重复造轮子），而是 Agent 之上的**流程层**。

### 核心能力

1. **Plan 引擎**：交互式引导，输出标准化 spec
2. **Loop 编排**：循环控制 + 任务调度 + 终止策略
3. **Verify 验证链**：可插拔的验证器（本地 / Web / 远程）
4. **Adapter 适配层**：对接 Claude Code / OpenCode / Kiro 等
5. **模板系统**：不同技术栈的项目模板，新项目秒级初始化

### 使用方式

```bash
# 初始化项目
psloop init

# Plan 阶段（交互式对齐）
psloop plan --feature "用户管理"

# 进入自循环
psloop run --verify local --max-iterations 50

# 升级到测试环境验证
psloop run --verify test --env staging
```

### 可复制性

- 团队成员一条命令安装
- 项目规范沉淀在模板里
- 验证逻辑标准化，不依赖个人配置
- 不绑定特定 AI 工具供应商

### 竞品参考

| 项目 | 定位 | 差异 |
|------|------|------|
| Ralph Loop（bash） | 最简循环 | 无产品化，纯手工 |
| continuous-claude | Claude Code 专用循环 | 绑定 Claude，不可移植 |
| Devin | 全栈 Agent | 闭源、贵、不可自托管 |
| SWE-agent | 学术研究 Agent | 面向 benchmark，不面向生产 |
| **PSLoop** | 流程编排层 | 可移植、可复制、面向团队、TypeScript 实现 |

---

## 五、关键设计决策记录

| 决策 | 结论 | 原因 |
|------|------|------|
| 实现语言 | TypeScript | 生态丰富、前后端通吃、团队熟悉、与 OpenCode/Kiro 生态一致 |
| 验证方式 | All in CLI | 统一接口，AI 只需"执行命令 + 读输出 + 判定" |
| 多形态验证 | 中间工具转 CLI | Playwright（Web）、osascript（GUI）、adb（App）等 |
| 多环境验证 | API = curl = CLI | 所有远程观测能力最终都是一条 shell 命令 |
| 状态管理 | 文件系统（specs/ + fix_plan.md + git） | 跨迭代持久化，人可读 |
| AI 工具绑定 | 通过 Adapter 解耦 | 可移植，不锁供应商 |
| Plan 阶段载体 | Skill / 文档（MVP），后续 CLI 子命令 | 先跑通再产品化 |
| Loop 阶段载体 | 基于 OpenCode 的 wrapper | 复用已有 Agent 能力，不重复造轮子 |
| UI 原型方式 | 纯 HTML | 零依赖，人可直接浏览器审阅 |
| 终止策略 | 同一错误 3 次 / 迭代上限 / token 上限 | 避免无限循环烧钱 |
| 环境接入 | 本地优先，逐步扩展测试/生产 | 小步快跑，复杂度递增 |

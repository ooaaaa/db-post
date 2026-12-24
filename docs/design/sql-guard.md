# SQL 安全拦截方案

> 本文只描述 Web 客户端的人类防误操作体验，不是 Agent HTTP API 的权限或安全边界。Agent 直调 `POST /api/{dbType}/sql` 不经过本方案。

## 设计原则

- DBX 面向生产数据库操作，Web 拦截用于降低人类误操作概率，不替代数据库权限、Service 鉴权、请求校验、超时和资源限制
- Agent 必须依据自身授权与执行策略决定是否提交危险 SQL，不能依赖 Web 确认流程
- Web 拦截逻辑在前端执行，用户可按连接策略确认或拒绝
- 检测用正则 + 简单模式匹配，不引入 SQL AST 解析
- 宁可误报（多确认一次），不漏报
- 用户可全局配置，也可按连接覆盖

---

## 拦截策略

### 按 SQL 类型分级

| SQL 类型 | 风险等级 | 拦截策略 |
|---------|---------|---------|
| SELECT（无 LIMIT） | 低 | 自动追加 LIMIT，底部提示 |
| SELECT（有 LIMIT） | 无 | 直接执行 |
| INSERT | 低 | 直接执行 |
| UPDATE（有 WHERE） | 低 | 直接执行 |
| UPDATE（无 WHERE） | 高 | 气泡确认："即将更新全表" |
| DELETE（有 WHERE） | 中 | 气泡确认："即将删除数据" |
| DELETE（无 WHERE） | 极高 | 气泡确认 + 提示"无 WHERE 条件，将删除全表数据" |
| DROP / TRUNCATE | 极高 | 气泡确认 + 输入目标名称二次确认 |
| ALTER | 高 | 气泡确认 |
| CREATE | 低 | 直接执行 |
| GRANT / REVOKE | 高 | 气泡确认 |
| EXPLAIN / EXPLAIN ANALYZE | 无 | 直接执行，不加 LIMIT |

---

## 核心接口

```typescript
// web/src/lib/sql-guard.ts

import type { SqlDialect } from './adapters/types'

/** 拦截结果 */
interface GuardResult {
  /** 是否允许直接执行（无需确认） */
  allowed: boolean
  /** 需要确认时的提示信息 */
  confirmMessage?: string
  /** 确认级别 */
  confirmLevel?: 'simple' | 'danger'
  /** danger 级别时需要用户输入的确认文本 */
  confirmInput?: string
  /** SQL 是否被自动修改（如追加 LIMIT） */
  modified?: boolean
  /** 修改后的 SQL */
  modifiedSql?: string
  /** 修改原因（展示给用户） */
  modifyReason?: string
}

/** 安全拦截配置 */
interface GuardConfig {
  /** SELECT 自动加 LIMIT 的上限，0 表示不自动添加 */
  autoLimit: number              // 默认 500
  /** DELETE 是否需要确认 */
  confirmDelete: boolean         // 默认 true
  /** 无 WHERE 的 UPDATE 是否需要确认 */
  confirmUpdateNoWhere: boolean  // 默认 true
  /** DROP/TRUNCATE 是否需要输入确认 */
  confirmDrop: boolean           // 默认 true
  /** ALTER 是否需要确认 */
  confirmAlter: boolean          // 默认 true
}

/** 连接级别安全模式 */
type SafeMode = 'readonly' | 'safe' | 'off'
// readonly: 拒绝所有非 SELECT 语句
// safe: 对危险操作弹确认（默认）
// off: 不拦截

/** 执行 SQL 前的安全检查 */
function guardSql(sql: string, config: GuardConfig, dialect: SqlDialect, safeMode: SafeMode): GuardResult
```

---

## 检测逻辑

### SELECT 自动加 LIMIT

仅在以下条件全部满足时自动追加：

1. 最外层语句是 SELECT（或 WITH ... SELECT）
2. 不是 EXPLAIN / EXPLAIN ANALYZE
3. 不是 SELECT INTO / INSERT INTO ... SELECT
4. 当前没有 LIMIT / TOP / FETCH FIRST / ROWNUM 子句
5. config.autoLimit > 0

追加方式通过 `dialect.buildLimit()` 实现，兼容各数据库分页语法。

### WHERE 子句检测

```typescript
function hasWhereClause(sql: string): boolean {
  // 去掉字符串字面量和注释
  const cleaned = stripCommentsAndStrings(sql)
  return /\bWHERE\b/i.test(cleaned)
}
```

简单但有效。对于 `DELETE FROM t WHERE 1=1` 这种等价无条件的不做深度分析，用户既然写了 WHERE 就尊重意图。

### DROP/TRUNCATE 目标提取

```typescript
function extractDropTarget(sql: string): string | null {
  const match = sql.match(
    /\b(?:DROP|TRUNCATE)\s+(?:TABLE|VIEW|INDEX|SCHEMA|DATABASE|SEQUENCE|FUNCTION|PROCEDURE)\s+(?:IF\s+EXISTS\s+)?(?:["'`\[])?(\w+)/i
  )
  return match?.[1] ?? null
}
```

### LIMIT 存在检测（多数据库）

| 数据库 | 检测正则 |
|--------|---------|
| PostgreSQL / MySQL / SQLite | `/\bLIMIT\s+\d+/i` |
| SQL Server | `/\bTOP\s+\d+/i` 或 `/\bFETCH\s+NEXT/i` |
| Oracle | `/\bFETCH\s+FIRST/i` 或 `/\bROWNUM\b/i` |

这个检测逻辑放在各 adapter 的 dialect 中实现：

```typescript
interface SqlDialect {
  // ...
  /** 检测 SQL 是否已有行数限制 */
  hasLimitClause(sql: string): boolean
}
```

---

## 只读模式

连接级别的 `safeMode: 'readonly'` 场景：

- 执行按钮旁显示锁图标 + tooltip "只读模式"
- 非 SELECT 语句执行时直接拦截，不弹确认，在结果区显示红色提示："当前连接为只读模式，仅允许 SELECT 查询"
- 用户可在连接设置中切换模式

---

## UI 交互

### 自动加 LIMIT（不弹窗）

在结果区底部显示一行信息栏：

```
ℹ️ 已自动限制为前 500 条  [移除限制] [修改上限]
```

点击"移除限制"：用原始 SQL 重新执行。
点击"修改上限"：弹出输入框修改 autoLimit 值。

### 普通确认（气泡确认）

使用已有的 `confirm-popover.tsx`，从执行按钮旁弹出：

```
⚠️ 即将删除数据（检测到 DELETE 语句）
  确认执行?
  [取消] [执行]
```

### 高危确认（气泡确认 + 输入）

```
⚠️ 即将执行 DROP TABLE "users"
  此操作不可逆，请输入表名确认：
  [______]
  [取消] [确认删除]
```

输入内容必须与提取的目标名完全匹配，确认按钮才可点击。

### 只读模式拒绝

不弹窗，直接在结果区显示：

```
🔒 当前连接为只读模式，仅允许执行 SELECT 查询
   如需执行写操作，请在连接设置中切换安全模式
```

---

## 配置持久化

```typescript
const GUARD_KEY = 'dbx:guard-config'

const DEFAULT_GUARD_CONFIG: GuardConfig = {
  autoLimit: 500,
  confirmDelete: true,
  confirmUpdateNoWhere: true,
  confirmDrop: true,
  confirmAlter: true,
}
```

连接级别的 `safeMode` 存储在 Connection 对象中：

```typescript
interface ConnectionBase {
  // ...
  safeMode?: SafeMode  // 默认 'safe'
}
```

---

## 不做什么

- 不做后端拦截（后端只保留已有的行数截断和超时）
- 不做 SQL AST 解析（正则够用，误报可接受）
- 不拦截存储过程/函数调用（CALL / SELECT func() 无法静态判定副作用）
- 不做事务管理（不自动包 BEGIN/ROLLBACK）
- 不做权限管理（数据库本身有权限控制）
- 不做审计日志（查询历史已经记录了所有执行过的 SQL）

---

## 实施步骤

1. 新建 `web/src/lib/sql-guard.ts`，实现 `guardSql()` 函数
2. `SqlDialect` 接口新增 `hasLimitClause()` 和 `buildLimit()` 方法
3. `sql-panel.tsx` 的 `executeQuery` 流程中插入 guard 检查
4. 实现确认 UI（复用 confirm-popover，新增带输入的 danger 变体）
5. 新增全局配置面板（设置入口放 Activity Bar 或命令面板）
6. Connection 表单中增加 safeMode 选择

# 任务：SQL 查询窗口增强

## 目标

将 SQL 查询窗口打造为专业级 SQL 编辑器，支持多语句智能识别、自动保存、选中执行、格式化等核心功能，并提供丰富的辅助特性提升日常查询效率。

---

## 任务清单

### P0 - 核心功能

- [x] 1. 编辑器基础增强（CodeMirror 6）
  - SQL 语法高亮（@codemirror/lang-sql）
  - 行号显示 + 当前行高亮
  - 多光标编辑支持
  - 编辑器高度可拖拽调整（待完善）

- [x] 2. 自动保存
  - 编辑器内容变化时 debounce 500ms 自动保存到 localStorage
  - 按 tab id 存储：`dbx:editor:{tabId}`
  - 页面刷新后恢复内容
  - 保存状态指示（已保存 / 未保存 / 保存中）

- [x] 3. 多 SQL 语句智能识别
  - 按分号 `;` 分割 SQL 语句块
  - 每个语句块左侧 gutter 区域显示运行按钮（play icon）
  - 点击按钮只执行该段 SQL
  - 光标所在的 SQL 块高亮背景标识
  - 空语句和注释块智能跳过

- [x] 4. 选中 SQL 运行和格式化
  - 有选中文本时，执行按钮变为"执行选中"
  - 有选中文本时，格式化按钮变为"格式化选中"
  - 无选中时，执行光标所在的 SQL 块
  - 格式化使用 sql-formatter 库

- [x] 5. 快捷键体系
  - `Cmd+Enter` / `Ctrl+Enter`：执行当前/选中 SQL
  - `Cmd+S` / `Ctrl+S`：手动保存（触发保存指示）
  - `Cmd+/` / `Ctrl+/`：切换行注释（CodeMirror 内置）

- [x] 6. 多结果 Tab 展示
  - 多条 SQL 执行后，结果区域用 Tab 切换
  - 每个结果 Tab 显示对应的 SQL 摘要
  - 支持关闭单个结果 Tab
  - DML 语句显示受影响行数


### P1 - 体验提升

- [ ] 7. SQL 智能补全
  - 关键字补全（SELECT, FROM, WHERE 等）
  - 当前连接的表名补全
  - 表的字段名补全（输入表名或别名后触发）
  - 补全项带类型图标和说明

- [ ] 8. 查询历史面板
  - 侧边抽屉形式打开
  - 按时间倒序展示
  - 显示 SQL 摘要、执行时间、行数、耗时
  - 支持搜索历史记录
  - 点击可重新填入编辑器执行
  - 存储上限 500 条，超出自动清理最早的

- [x] 9. 结果表格增强
  - NULL 值高亮显示（灰色斜体 `NULL`，区分空字符串）
  - 点击列头排序（前端排序，支持升序/降序/取消）
  - 单元格点击复制值
  - 空字符串特殊显示 (empty)
  - JSON 对象值特殊渲染

- [x] 10. 复制行为优化（基础）
  - 点击单元格复制值
  - 复制整个结果集（Tab 分隔）
  - 导出 CSV
  - [ ] 右键菜单：复制行为 INSERT / 复制行为 CSV（待实现）

### P2 - 锦上添花

- [ ] 11. SQL 片段收藏
  - 常用 SQL 可收藏，存 localStorage
  - 收藏管理面板（重命名、删除、分组）
  - 快速插入收藏的 SQL 到编辑器
  - 内置常用模板（EXPLAIN ANALYZE、常用 JOIN 等）

- [ ] 12. 执行计划可视化
  - 结果区"执行计划" Tab
  - 自动在 SQL 前加 `EXPLAIN (ANALYZE, FORMAT JSON)`
  - 树形可视化展示执行节点
  - 标注耗时最长的节点（红色高亮）
  - 显示每个节点的行数估算 vs 实际

- [ ] 13. 安全提示
  - SELECT * 无 LIMIT 时编辑器内黄色波浪线提醒
  - DELETE/UPDATE 无 WHERE 时红色警告
  - 执行 DDL 语句前二次确认弹窗

- [ ] 14. 列筛选
  - 列头小漏斗图标
  - 支持文本包含、等于、不等于等条件
  - 前端过滤，不重新查询

---

## 技术设计

### 编辑器架构

```
CodeMirror 6 扩展栈：
├── @codemirror/lang-sql          # SQL 语言支持
├── @codemirror/autocomplete      # 自动补全框架
├── sql-formatter                 # SQL 格式化
├── 自定义扩展
│   ├── sqlBlockHighlight         # SQL 块识别 + 背景高亮
│   ├── runButtonGutter           # 左侧运行按钮 gutter
│   ├── autoSave                  # 自动保存扩展
│   └── safetyLint                # 安全提示 lint
```

### SQL 语句分割算法

```typescript
interface SqlBlock {
  // SQL 文本（去除前后空白）
  sql: string
  // 在编辑器中的起始行号（0-based）
  startLine: number
  // 在编辑器中的结束行号（0-based）
  endLine: number
  // 在编辑器中的起始字符位置
  from: number
  // 在编辑器中的结束字符位置
  to: number
}

/**
 * 分割规则：
 * 1. 以分号 ; 作为语句分隔符
 * 2. 忽略字符串内的分号（单引号、双引号）
 * 3. 忽略注释内的分号（-- 单行注释、/* 多行注释）
 * 4. 空语句（只有空白和注释）跳过
 * 5. 最后一条语句可以没有分号
 */
function splitSqlBlocks(doc: Text): SqlBlock[]
```

### 自动保存数据结构

```typescript
// localStorage key: dbx_editor_{tabId}
interface EditorSaveData {
  // 编辑器内容
  content: string
  // 光标位置
  cursorPos: number
  // 保存时间戳
  savedAt: number
  // 关联的连接 ID
  connectionId: string
}

// localStorage key: dbx_query_tabs
interface QueryTabState {
  // 所有打开的查询 Tab
  tabs: {
    id: string
    title: string
    connectionId: string
    createdAt: number
  }[]
  // 当前激活的 Tab ID
  activeTabId: string
}
```

### 查询历史数据结构

```typescript
// localStorage key: dbx_query_history
interface QueryHistoryItem {
  id: string
  sql: string
  connectionId: string
  connectionName: string
  executedAt: number
  duration: number
  rowCount: number
  error?: string
  // SQL 类型：SELECT / INSERT / UPDATE / DELETE / DDL / OTHER
  type: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'DDL' | 'OTHER'
}
```

### 多结果展示数据结构

```typescript
interface QueryResult {
  id: string
  // 对应的 SQL（截取前 80 字符作为 Tab 标题）
  sql: string
  // 执行状态
  status: 'running' | 'success' | 'error'
  // 结果数据
  columns?: string[]
  rows?: any[][]
  // 统计信息
  rowCount?: number
  duration?: number
  affectedRows?: number
  // 错误信息
  error?: string
  // 执行时间
  executedAt: number
}
```

### SQL 收藏数据结构

```typescript
// localStorage key: dbx_sql_snippets
interface SqlSnippet {
  id: string
  title: string
  sql: string
  // 分组标签
  group?: string
  createdAt: number
  updatedAt: number
}
```


### 快捷键映射

| 快捷键 | macOS | Windows/Linux | 功能 |
|--------|-------|---------------|------|
| 执行 | `Cmd+Enter` | `Ctrl+Enter` | 执行选中/当前 SQL 块 |
| 格式化 | `Cmd+Shift+F` | `Ctrl+Shift+F` | 格式化选中/全部 |
| 保存 | `Cmd+S` | `Ctrl+S` | 手动保存 |
| 注释 | `Cmd+/` | `Ctrl+/` | 切换行注释 |
| 全选 | `Cmd+A` | `Ctrl+A` | 全选编辑器内容 |
| 查找 | `Cmd+F` | `Ctrl+F` | 编辑器内查找替换 |

### 运行按钮 Gutter 设计

```
行号 | 运行按钮 | 代码内容
-----|----------|--------
  1  |    >     | SELECT
  2  |          |   u.id, u.username
  3  |          | FROM users u
  4  |          | WHERE u.status = 'active'
  5  |          | LIMIT 50;
  6  |          |
  7  |    >     | UPDATE users
  8  |          | SET status = 'inactive'
  9  |          | WHERE last_login < '2025-01-01';
```

- 运行按钮只出现在每个 SQL 块的第一行
- hover 时按钮高亮，tooltip 显示"运行此语句"
- 点击后该 SQL 块背景闪烁一下表示已触发
- 正在执行时按钮变为 spinner

---

## 组件结构

```
web/src/components/
├── sql-editor/
│   ├── index.tsx                 # 主组件（编辑器 + 结果区）
│   ├── editor.tsx                # CodeMirror 编辑器封装
│   ├── extensions/
│   │   ├── sql-block.ts          # SQL 块识别 + 高亮
│   │   ├── run-gutter.ts         # 运行按钮 gutter
│   │   ├── auto-save.ts          # 自动保存扩展
│   │   └── safety-lint.ts        # 安全提示 lint
│   ├── toolbar.tsx               # 工具栏（执行、格式化、保存、历史）
│   ├── result-panel.tsx          # 结果面板（多 Tab）
│   ├── result-table.tsx          # 单个结果表格
│   ├── cell-detail.tsx           # 单元格详情弹窗
│   ├── history-drawer.tsx        # 查询历史抽屉
│   ├── snippet-panel.tsx         # SQL 收藏面板
│   └── explain-tree.tsx          # 执行计划可视化
├── ui/
│   └── ... (已有 shadcn 组件)
```

---

## 依赖清单

| 包名 | 用途 | 大小 |
|------|------|------|
| @codemirror/view | 编辑器核心视图 | - |
| @codemirror/state | 编辑器状态管理 | - |
| @codemirror/lang-sql | SQL 语言支持 | ~15KB |
| @codemirror/autocomplete | 自动补全 | ~20KB |
| @codemirror/search | 查找替换 | ~10KB |
| @codemirror/commands | 基础命令 | ~5KB |
| codemirror | 基础包（含主题等） | - |
| sql-formatter | SQL 格式化 | ~50KB |

---

## 实现顺序

1. 安装 CodeMirror 6 相关依赖
2. 实现基础编辑器组件（语法高亮、行号、主题）
3. 实现自动保存扩展
4. 实现 SQL 块分割算法
5. 实现运行按钮 gutter
6. 实现选中执行 + 格式化
7. 实现快捷键绑定
8. 实现多结果 Tab 面板
9. 实现 NULL 高亮 + 列排序
10. 实现查询历史面板
11. 实现 SQL 补全
12. 实现单元格详情 + 复制优化
13. 实现 SQL 收藏
14. 实现执行计划可视化
15. 实现安全提示 lint

---

## 测试要点

- [ ] 编辑器语法高亮正确
- [ ] 自动保存：修改内容后刷新页面，内容恢复
- [ ] SQL 块识别：多条 SQL 正确分割，注释和字符串内分号不误判
- [ ] 运行按钮：每个 SQL 块第一行显示，点击只执行该块
- [ ] 选中执行：选中部分 SQL 后 Cmd+Enter 只执行选中部分
- [ ] 格式化：全量格式化和选中格式化都正常
- [ ] 快捷键：所有快捷键响应正确
- [ ] 多结果 Tab：多条 SQL 执行后结果分 Tab 展示
- [ ] NULL 高亮：NULL 值和空字符串视觉区分
- [ ] 列排序：点击列头排序正常
- [ ] 查询历史：记录完整，搜索和重新执行正常
- [ ] SQL 补全：表名、字段名补全正确
- [ ] 安全提示：SELECT * 无 LIMIT、DELETE 无 WHERE 有提示
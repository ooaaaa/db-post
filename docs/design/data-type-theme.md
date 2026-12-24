# 数据类型配色与字体方案

## 设计目标

为 DataGrid 中不同数据类型的单元格值提供统一、克制的视觉区分方案，同时确定全站字体策略，兼顾信息密度与阅读舒适度。

## 配色方案

### 设计原则

1. **低饱和度**：配色仅辅助识别，不喧宾夺主。使用 Tailwind 调色板中偏低饱和的色阶
2. **跨数据库一致**：所有 adapter 按数据类型分类共享同一套颜色语义，无需每种数据库单独设计
3. **深色模式兼容**：使用 CSS 变量定义颜色，dark 模式自动适配
4. **字符串最安静**：作为最常见类型，字符串使用默认前景色，不着色

### 类型分类与色值

将所有数据库类型归为 7 大类，每类对应一个语义色：

| 类型分类 | 包含类型 | CSS 变量 | Light 色值 | Dark 色值 | 设计意图 |
|---------|---------|----------|-----------|----------|---------|
| 数字（整数） | integer, bigint, serial, int, tinyint, smallint, number | `--cell-int` | `oklch(0.45 0.12 160)` | `oklch(0.72 0.12 160)` | 深绿，呼应主色调 |
| 数字（浮点） | numeric, decimal, real, float, double, money | `--cell-float` | `oklch(0.48 0.10 185)` | `oklch(0.70 0.10 185)` | 青绿，与整数微妙区分 |
| 字符串 | varchar, text, char, nvarchar, clob | `--cell-string` | `oklch(0.35 0.01 155)` | `oklch(0.75 0.01 155)` | 近黑/近白，最中性 |
| 布尔 | boolean, bit | `--cell-boolean` | `oklch(0.55 0.12 75)` | `oklch(0.72 0.12 75)` | 琥珀色，状态语义 |
| 日期时间 | timestamp, date, time, datetime, interval | `--cell-datetime` | `oklch(0.55 0.02 250)` | `oklch(0.62 0.02 250)` | 灰蓝，辅助信息感 |
| JSON / 结构化 | json, jsonb, xml, array | `--cell-json` | `oklch(0.45 0.08 250)` | `oklch(0.70 0.08 250)` | 蓝色，结构化数据 |
| 标识符 | uuid, uniqueidentifier, rowid | `--cell-uuid` | `oklch(0.52 0.06 160)` | `oklch(0.68 0.06 160)` | 灰绿，不是用户关注重点 |

### 特殊值样式

| 值 | 样式 | 说明 |
|----|------|------|
| NULL | `text-muted-foreground/40` + italic + 10px | 明确"无值"语义 |
| 空字符串 | `text-muted-foreground/30` + italic + 10px | 区别于 NULL |
| 二进制 | `text-muted-foreground` | 通常不可直接阅读 |

### 类型归类映射

每个 adapter 的 `type-colors.ts` 需要将具体类型名映射到上述 7 个分类之一。映射规则：

```
整数: serial, bigserial, smallserial, integer, bigint, smallint, int, int2, int4, int8,
      tinyint, mediumint, number(无小数)
浮点: decimal, numeric, real, double, float, money, smallmoney, binary_float, binary_double
字符串: varchar, text, char, nvarchar, nchar, clob, nclob, character varying, name, enum, set
布尔: boolean, bool, bit
日期: timestamp, timestamptz, date, time, datetime, datetime2, datetimeoffset, interval, year
JSON: json, jsonb, xml, xmltype, array (含 [] 后缀)
标识符: uuid, uniqueidentifier, rowid, urowid
```

未匹配的类型使用字符串色（最中性）作为 fallback。

## 字体方案

### 三层字体策略

```css
:root {
  --font-ui:   "Geist", system-ui, -apple-system, sans-serif;
  --font-data: "Geist Mono", "JetBrains Mono", "Fira Code", ui-monospace, monospace;
  --font-code: var(--font-data);
}
```

### 使用场景

| 场景 | 字体变量 | 字号 | 行高 | 说明 |
|------|---------|------|------|------|
| 导航、侧边栏、按钮 | `--font-ui` | 13px | 1.5 | 比例字体，阅读效率高 |
| 数据网格单元格 | `--font-data` | 13px | 1.4 | 等宽对齐，数字列整齐 |
| SQL 编辑器 | `--font-code` | 13px | 1.6 | 等宽，行高宽松适合编辑 |
| 表头字段名 | `--font-data` | 12px | 1.3 | 等宽，与数据对齐 |
| 表头类型标注 | `--font-data` | 11px | 1.2 | 辅助信息，更小号 |
| 表头注释 | `--font-ui` | 11px | 1.3 | 自然语言，用比例字体 |
| 表单输入 | `--font-ui` | 14px | 1.5 | 用户填写内容 |

### 数字列增强

所有数字列额外应用 `font-variant-numeric: tabular-nums`，确保等宽数字列对齐（Geist Mono 天然满足此需求）。

### 字体加载

项目已通过 Next.js `next/font/google` 加载 Geist 和 Geist Mono，无需额外引入字体包。当前配置已满足需求：

```tsx
const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
```

## 实现方式

### CSS 变量定义

在 `globals.css` 的 `:root` 和 `.dark` 中定义 7 个单元格颜色变量。

### Tailwind 集成

在 `@theme inline` 中注册颜色变量，使其可通过 `text-cell-int` 等类名使用。

### 统一配色工具

将各 adapter 独立维护的 `TYPE_COLOR_MAP` 改为引用统一的 CSS 变量 class：

- `text-cell-int` — 整数
- `text-cell-float` — 浮点
- `text-cell-string` — 字符串
- `text-cell-boolean` — 布尔
- `text-cell-datetime` — 日期时间
- `text-cell-json` — JSON/结构化
- `text-cell-uuid` — 标识符

每个 adapter 的 `type-colors.ts` 只负责将本数据库的具体类型名映射到这 7 个 class 之一。

### CellValue 组件

保持现有逻辑不变，继续通过 `getCellColor()` 获取 class，只是返回值从硬编码的 Tailwind 颜色变为语义化的 `text-cell-*` 类名。

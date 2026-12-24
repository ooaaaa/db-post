/**
 * HBase REST 响应的 Base64 编解码与结构解析
 * 纯函数，独立于 HTTP 调用，便于单测
 */

/** 统一的单元格结构 */
export interface HbaseCell {
  column: string
  value: string
  timestamp: number
}

/** 统一的行结构 */
export interface HbaseRow {
  rowKey: string
  cells: HbaseCell[]
}

/** HBase REST 返回的原始 Cell */
interface RawCell {
  column?: unknown
  $?: unknown
  timestamp?: unknown
}

/** HBase REST 返回的原始 Row */
interface RawRow {
  key?: unknown
  Cell?: unknown
}

/** UTF-8 字符串转 Base64 */
export function toBase64(value: string): string {
  return Buffer.from(value, 'utf-8').toString('base64')
}

/**
 * 拼接命名空间与表名
 * HBase REST 使用 Java TableName 形式 `namespace:table`
 */
export function qualifiedTable(namespace: string | undefined, table: string): string {
  return namespace ? `${namespace}:${table}` : table
}

/** Base64 转 UTF-8 字符串，非字符串输入返回空串 */
export function fromBase64(value: unknown): string {
  if (typeof value !== 'string') return ''
  return Buffer.from(value, 'base64').toString('utf-8')
}

/** 解析单个 Cell，字段缺失时降级为空值而非抛错 */
function parseCell(raw: RawCell): HbaseCell {
  return {
    column: fromBase64(raw.column),
    value: fromBase64(raw.$),
    timestamp: Number(raw.timestamp) || 0,
  }
}

/** 从原始响应中取出 Row 数组 */
function extractRows(data: unknown): RawRow[] {
  if (typeof data !== 'object' || data === null) return []
  const rows = (data as Record<string, unknown>).Row
  return Array.isArray(rows) ? (rows as RawRow[]) : []
}

/** 解析单行读取（get）响应 */
export function parseRowResponse(data: unknown, rowKey: string): HbaseRow {
  const rows = extractRows(data)
  if (rows.length === 0) return { rowKey, cells: [] }
  const cells = Array.isArray(rows[0].Cell) ? (rows[0].Cell as RawCell[]).map(parseCell) : []
  return { rowKey, cells }
}

/** scan 响应解析结果 */
export interface HbaseScanResult {
  rows: HbaseRow[]
  totalRows: number
  truncated: boolean
}

/**
 * 解析范围扫描（scan）响应
 * truncated 由调用方根据"是否还有后续批次"判定，不用 rows.length >= limit 猜测
 */
export function parseScanResponse(data: unknown, truncated: boolean): HbaseScanResult {
  const rows = extractRows(data).map((row) => ({
    rowKey: fromBase64(row.key),
    cells: Array.isArray(row.Cell) ? (row.Cell as RawCell[]).map(parseCell) : [],
  }))
  return { rows, totalRows: rows.length, truncated }
}

/** 构造 put 请求体 */
export function buildPutBody(rowKey: string, cells: { column: string; value: string }[]): Record<string, unknown> {
  return {
    Row: [
      {
        key: toBase64(rowKey),
        Cell: cells.map((cell) => ({
          column: toBase64(cell.column),
          $: toBase64(cell.value),
        })),
      },
    ],
  }
}

/** 构造 createTable 的 schema 请求体 */
export function buildTableSchema(
  table: string,
  columnFamilies: { name: string; maxVersions?: number }[],
): Record<string, unknown> {
  return {
    name: table,
    ColumnSchema: columnFamilies.map((cf) => ({
      name: cf.name,
      VERSIONS: cf.maxVersions ?? 1,
    })),
  }
}

/**
 * 构造行读取路径
 * 指定 columns 时追加列过滤段
 */
export function buildRowPath(baseUrl: string, table: string, rowKey: string, columns?: string[]): string {
  let url = `${baseUrl}/${table}/${encodeURIComponent(rowKey)}`
  if (columns && columns.length > 0) url += `/${columns.join(',')}`
  return url
}

/** 构造 scanner 创建请求体 */
export function buildScannerBody(params: {
  limit: number
  startRow?: string
  stopRow?: string
  columns?: string[]
}): Record<string, unknown> {
  // 多取一条用于判断是否还有后续数据
  const body: Record<string, unknown> = { batch: params.limit + 1 }
  if (params.startRow !== undefined) body.startRow = toBase64(params.startRow)
  if (params.stopRow !== undefined) body.endRow = toBase64(params.stopRow)
  if (params.columns && params.columns.length > 0) {
    body.column = params.columns.map(toBase64)
  }
  return body
}

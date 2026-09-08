/**
 * 查询结果导出工具
 * CSV / JSON / Excel / INSERT 导出 + 剪贴板复制
 * 纯 TS/JS 实现，无外部依赖
 */

interface ExportColumn {
  name: string
}

// === 下载文件 ===

/** 导出为 CSV 文件 */
export function exportCSV(
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
  filename = 'query-result.csv'
): void {
  const csv = buildCSV(columns, rows)
  downloadBlob(csv, filename, 'text/csv;charset=utf-8')
}

/** 导出为 JSON 文件 */
export function exportJSON(
  rows: Record<string, unknown>[],
  filename = 'query-result.json'
): void {
  const json = JSON.stringify(rows, null, 2)
  downloadBlob(json, filename, 'application/json')
}

/** 导出为 Excel（.xlsx）文件，纯前端实现 */
export function exportExcel(
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
  filename = 'query-result.xlsx',
  sql?: string
): void {
  const xlsx = buildXLSX(columns, rows, sql)
  const blob = new Blob([xlsx.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  triggerDownload(blob, filename)
}

// === 剪贴板复制 ===

/** 复制为 JSON 到剪贴板 */
export async function copyAsJSON(
  rows: Record<string, unknown>[]
): Promise<void> {
  const json = JSON.stringify(rows, null, 2)
  await navigator.clipboard.writeText(json)
}

/** 复制为 INSERT 语句到剪贴板 */
export async function copyAsInsert(
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
  tableName = 'table_name'
): Promise<void> {
  const insert = buildInsertStatements(columns, rows, tableName)
  await navigator.clipboard.writeText(insert)
}

/** 复制为 TSV 到剪贴板（保留兼容） */
export async function copyAsTSV(
  columns: ExportColumn[],
  rows: Record<string, unknown>[]
): Promise<void> {
  const header = columns.map((c) => c.name).join('\t')
  const body = rows.map((row) =>
    columns.map((c) => row[c.name] ?? '').join('\t')
  )
  await navigator.clipboard.writeText([header, ...body].join('\n'))
}

/** 复制单个值到剪贴板 */
export async function copyCellValue(value: unknown): Promise<void> {
  if (value === null || value === undefined) return
  await navigator.clipboard.writeText(String(value))
}

// === 全表分页下载 ===

export interface FullTableDownloadOptions {
  /** 执行 SQL 的函数 */
  executeSql: (sql: string) => Promise<{ rows: Record<string, unknown>[]; columns: ExportColumn[] }>
  /** 基础查询 SQL（不带 LIMIT/OFFSET） */
  baseSql: string
  /** 表名（用于文件名和 INSERT 语句） */
  tableName: string
  /** 每页大小 */
  pageSize?: number
  /** 导出格式 */
  format: 'csv' | 'json' | 'excel'
  /** 进度回调 (fetchedRows, totalRows) */
  onProgress?: (fetched: number, total: number) => void
  /** 取消信号 */
  signal?: AbortSignal
}

/**
 * 全表分页滚动下载
 * 先查询总数，再分页获取，最终导出文件
 */
export async function downloadFullTable(options: FullTableDownloadOptions): Promise<void> {
  const { executeSql, baseSql, tableName, pageSize = 5000, format, onProgress, signal } = options

  // 1. 获取总行数
  const countSql = `SELECT COUNT(*) AS cnt FROM (${stripLimitOffset(baseSql)}) AS _t`
  const countResult = await executeSql(countSql)
  const total = Number(countResult.rows[0]?.cnt ?? 0)

  if (total === 0) return

  onProgress?.(0, total)

  // 2. 分页获取所有数据
  const allRows: Record<string, unknown>[] = []
  let columns: ExportColumn[] = []
  let offset = 0

  const baseWithoutLimit = stripLimitOffset(baseSql)

  while (offset < total) {
    if (signal?.aborted) throw new DOMException('Download aborted', 'AbortError')

    const pageSql = `${baseWithoutLimit} LIMIT ${pageSize} OFFSET ${offset}`
    const pageResult = await executeSql(pageSql)

    if (offset === 0) {
      columns = pageResult.columns
    }

    allRows.push(...pageResult.rows)
    offset += pageSize
    onProgress?.(Math.min(allRows.length, total), total)
  }

  // 3. 导出文件
  const filename = `${tableName}-full`
  switch (format) {
    case 'csv':
      exportCSV(columns, allRows, `${filename}.csv`)
      break
    case 'json':
      exportJSON(allRows, `${filename}.json`)
      break
    case 'excel':
      exportExcel(columns, allRows, `${filename}.xlsx`, baseSql)
      break
  }
}

// === 内部工具函数 ===

function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob(['\uFEFF' + content], { type: mimeType })
  triggerDownload(blob, filename)
}

/** 通用文件下载（兼容 Chrome sandbox） */
function triggerDownload(blob: Blob, filename: string): void {
  // 优先使用 File System Access API（Chrome 86+）
  // 可在 sandbox iframe 中正常工作，且文件名由用户确认
  if ('showSaveFilePicker' in window) {
    const ext = filename.split('.').pop() || ''
    const mimeMap: Record<string, string> = {
      csv: 'text/csv',
      json: 'application/json',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }
    ;(window as unknown as { showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle> })
      .showSaveFilePicker({
        suggestedName: filename,
        types: [{
          description: `${ext.toUpperCase()} 文件`,
          accept: { [mimeMap[ext] || 'application/octet-stream']: [`.${ext}`] },
        }],
      })
      .then((handle) => handle.createWritable())
      .then(async (writable) => {
        await writable.write(blob)
        await writable.close()
      })
      .catch(() => {
        // 用户取消或 API 不可用，fallback
        fallbackDownload(blob, filename)
      })
    return
  }

  fallbackDownload(blob, filename)
}

/** 传统 blob URL 下载（fallback） */
function fallbackDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, 100)
}

/** 构建 CSV 文本 */
function buildCSV(columns: ExportColumn[], rows: Record<string, unknown>[]): string {
  const header = columns.map((c) => escapeCSVField(c.name)).join(',')
  const body = rows.map((row) =>
    columns.map((c) => escapeCSVField(row[c.name])).join(',')
  )
  return [header, ...body].join('\n')
}

function escapeCSVField(value: unknown): string {
  if (value === null || value === undefined) return ''
  const s = String(value)
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

/** 构建 INSERT 语句 */
function buildInsertStatements(
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
  tableName: string
): string {
  const colNames = columns.map((c) => `"${c.name}"`).join(', ')
  const statements = rows.map((row) => {
    const values = columns.map((c) => formatSqlValue(row[c.name])).join(', ')
    return `INSERT INTO "${tableName}" (${colNames}) VALUES (${values});`
  })
  return statements.join('\n')
}

function formatSqlValue(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  const s = String(value)
  return `'${s.replace(/'/g, "''")}'`
}

/** 去除 SQL 末尾的 LIMIT/OFFSET */
function stripLimitOffset(sql: string): string {
  return sql
    .replace(/;\s*$/, '')
    .replace(/\s+LIMIT\s+\d+(\s+OFFSET\s+\d+)?\s*$/i, '')
    .replace(/\s+OFFSET\s+\d+\s*$/i, '')
}

// === 纯前端 XLSX 生成（基于 Open XML 规范） ===

/**
 * 构建简易 XLSX 文件（ZIP 格式 Open XML）
 * 纯前端实现，不依赖任何第三方库
 * sheet1 = 数据，sheet2 = SQL
 */
function buildXLSX(columns: ExportColumn[], rows: Record<string, unknown>[], sql?: string): Uint8Array {
  // Sheet1: 数据
  const sheetData = buildSheetDataXML(columns, rows)
  const worksheet1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>${sheetData}</sheetData>
</worksheet>`

  // Sheet2: SQL（如果有）
  const hasSqlSheet = Boolean(sql)
  let worksheet2 = ''
  if (hasSqlSheet) {
    const sqlCell = `<c r="A1" t="inlineStr"><is><t>${escapeXml(sql!)}</t></is></c>`
    worksheet2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData><row r="1">${sqlCell}</row></sheetData>
</worksheet>`
  }

  const sheetsXml = hasSqlSheet
    ? `<sheets><sheet name="数据" sheetId="1" r:id="rId1"/><sheet name="SQL" sheetId="2" r:id="rId2"/></sheets>`
    : `<sheets><sheet name="数据" sheetId="1" r:id="rId1"/></sheets>`

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
${sheetsXml}
</workbook>`

  const overrides = hasSqlSheet
    ? `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    : `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${overrides}
</Types>`

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

  const wbRels = hasSqlSheet
    ? `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>`
    : `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>`

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${wbRels}
</Relationships>`

  // 打包为 ZIP
  const files: ZipEntry[] = [
    { path: '[Content_Types].xml', content: contentTypes },
    { path: '_rels/.rels', content: rels },
    { path: 'xl/workbook.xml', content: workbook },
    { path: 'xl/_rels/workbook.xml.rels', content: workbookRels },
    { path: 'xl/worksheets/sheet1.xml', content: worksheet1 },
  ]

  if (hasSqlSheet) {
    files.push({ path: 'xl/worksheets/sheet2.xml', content: worksheet2 })
  }

  return buildZip(files)
}

function buildSheetDataXML(columns: ExportColumn[], rows: Record<string, unknown>[]): string {
  const parts: string[] = []

  // 表头行
  const headerCells = columns.map((c, i) => {
    const ref = cellRef(i, 0)
    return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(c.name)}</t></is></c>`
  })
  parts.push(`<row r="1">${headerCells.join('')}</row>`)

  // 数据行
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]
    const cells = columns.map((c, i) => {
      const ref = cellRef(i, r + 1)
      const val = row[c.name]
      if (val === null || val === undefined) {
        return `<c r="${ref}"/>`
      }
      if (typeof val === 'number') {
        return `<c r="${ref}"><v>${val}</v></c>`
      }
      return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(String(val))}</t></is></c>`
    })
    parts.push(`<row r="${r + 2}">${cells.join('')}</row>`)
  }

  return parts.join('')
}

function cellRef(col: number, row: number): string {
  let colStr = ''
  let c = col
  do {
    colStr = String.fromCharCode(65 + (c % 26)) + colStr
    c = Math.floor(c / 26) - 1
  } while (c >= 0)
  return `${colStr}${row + 1}`
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// === 简易 ZIP 打包（Store 模式，无压缩） ===

interface ZipEntry {
  path: string
  content: string
}

function buildZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder()
  const files = entries.map((e) => ({
    path: encoder.encode(e.path),
    data: encoder.encode(e.content),
  }))

  // 计算总大小
  let offset = 0
  const localHeaders: Uint8Array[] = []
  const centralHeaders: Uint8Array[] = []

  for (const file of files) {
    const localHeaderOffset = offset
    const localHeader = buildLocalFileHeader(file.path, file.data)
    localHeaders.push(localHeader)
    offset += localHeader.length + file.data.length

    const centralHeader = buildCentralDirHeader(file.path, file.data, localHeaderOffset)
    centralHeaders.push(centralHeader)
  }

  const centralDirOffset = offset
  let centralDirSize = 0
  for (const h of centralHeaders) centralDirSize += h.length

  const endRecord = buildEndOfCentralDir(files.length, centralDirSize, centralDirOffset)

  // 拼接所有数据
  const totalSize = offset + centralDirSize + endRecord.length
  const result = new Uint8Array(totalSize)
  let pos = 0

  for (let i = 0; i < files.length; i++) {
    result.set(localHeaders[i], pos)
    pos += localHeaders[i].length
    result.set(files[i].data, pos)
    pos += files[i].data.length
  }
  for (const h of centralHeaders) {
    result.set(h, pos)
    pos += h.length
  }
  result.set(endRecord, pos)

  return result
}

function buildLocalFileHeader(name: Uint8Array, data: Uint8Array): Uint8Array {
  const header = new Uint8Array(30 + name.length)
  const view = new DataView(header.buffer)

  view.setUint32(0, 0x04034b50, true)  // 签名
  view.setUint16(4, 20, true)           // 版本
  view.setUint16(6, 0, true)            // 标志
  view.setUint16(8, 0, true)            // 压缩方法 (Store)
  view.setUint16(10, 0, true)           // 修改时间
  view.setUint16(12, 0, true)           // 修改日期
  view.setUint32(14, crc32(data), true) // CRC-32
  view.setUint32(18, data.length, true) // 压缩大小
  view.setUint32(22, data.length, true) // 原始大小
  view.setUint16(26, name.length, true) // 文件名长度
  view.setUint16(28, 0, true)           // 扩展字段长度

  header.set(name, 30)
  return header
}

function buildCentralDirHeader(name: Uint8Array, data: Uint8Array, localOffset: number): Uint8Array {
  const header = new Uint8Array(46 + name.length)
  const view = new DataView(header.buffer)

  view.setUint32(0, 0x02014b50, true)      // 签名
  view.setUint16(4, 20, true)               // 制作版本
  view.setUint16(6, 20, true)               // 解压版本
  view.setUint16(8, 0, true)                // 标志
  view.setUint16(10, 0, true)               // 压缩方法
  view.setUint16(12, 0, true)               // 修改时间
  view.setUint16(14, 0, true)               // 修改日期
  view.setUint32(16, crc32(data), true)     // CRC-32
  view.setUint32(20, data.length, true)     // 压缩大小
  view.setUint32(24, data.length, true)     // 原始大小
  view.setUint16(28, name.length, true)     // 文件名长度
  view.setUint16(30, 0, true)               // 扩展字段长度
  view.setUint16(32, 0, true)               // 文件注释长度
  view.setUint16(34, 0, true)               // 起始磁盘
  view.setUint16(36, 0, true)               // 内部属性
  view.setUint32(38, 0, true)               // 外部属性
  view.setUint32(42, localOffset, true)     // 本地文件头偏移

  header.set(name, 46)
  return header
}

function buildEndOfCentralDir(count: number, size: number, offset: number): Uint8Array {
  const record = new Uint8Array(22)
  const view = new DataView(record.buffer)

  view.setUint32(0, 0x06054b50, true)  // 签名
  view.setUint16(4, 0, true)           // 磁盘号
  view.setUint16(6, 0, true)           // 中央目录起始磁盘
  view.setUint16(8, count, true)       // 本磁盘记录数
  view.setUint16(10, count, true)      // 总记录数
  view.setUint32(12, size, true)       // 中央目录大小
  view.setUint32(16, offset, true)     // 中央目录偏移
  view.setUint16(20, 0, true)          // 注释长度

  return record
}

// CRC-32 查找表
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8)
  }
  return (crc ^ 0xFFFFFFFF) >>> 0
}

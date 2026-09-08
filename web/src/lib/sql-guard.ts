/**
 * SQL 安全拦截
 * 前端执行 SQL 前的安全检查，防止误操作
 */

import type { SqlDialect, SafeMode } from './adapters/types'
import { getSqlType } from './sql-utils'

// ===== 拦截结果 =====

export interface GuardResult {
  /** 是否允许直接执行（无需确认） */
  allowed: boolean
  /** 需要确认时的提示信息 */
  confirmMessage?: string
  /** 确认级别：simple=普通风险，danger=高危操作 */
  confirmLevel?: 'simple' | 'danger'
  /** SQL 是否被自动修改 */
  modified?: boolean
  /** 修改后的 SQL */
  modifiedSql?: string
  /** 修改原因 */
  modifyReason?: string
  /** 只读模式拒绝 */
  blocked?: boolean
  /** 拒绝原因 */
  blockReason?: string
}

// ===== 拦截配置 =====

export interface GuardConfig {
  /** SELECT 自动加 LIMIT 的上限，0=不自动添加 */
  autoLimit: number
}

export const DEFAULT_GUARD_CONFIG: GuardConfig = {
  autoLimit: 500,
}

// ===== localStorage 持久化 =====

const GUARD_KEY = 'dbx:guard-config'

export function loadGuardConfig(): GuardConfig {
  try {
    const raw = localStorage.getItem(GUARD_KEY)
    if (!raw) return { ...DEFAULT_GUARD_CONFIG }
    return { ...DEFAULT_GUARD_CONFIG, ...JSON.parse(raw) }
  } catch {
    return { ...DEFAULT_GUARD_CONFIG }
  }
}

export function saveGuardConfig(config: Partial<GuardConfig>): void {
  const current = loadGuardConfig()
  localStorage.setItem(GUARD_KEY, JSON.stringify({ ...current, ...config }))
}

// ===== 核心拦截逻辑 =====

/**
 * 执行 SQL 前的安全检查
 */
export function guardSql(
  sql: string,
  config: GuardConfig,
  dialect: SqlDialect,
  safeMode: SafeMode = 'safe',
): GuardResult {
  const statements = splitStatementsForAnalysis(sql)

  if (safeMode === 'readonly' && statements.some(isMutatingStatement)) {
    return {
      allowed: false,
      blocked: true,
      blockReason: '当前连接为只读模式，仅允许执行查询',
    }
  }

  if (safeMode === 'off') {
    return { allowed: true }
  }

  const risk = getHighestRisk(statements)
  if (risk) {
    return {
      allowed: false,
      confirmMessage: risk.message,
      confirmLevel: risk.level === 'danger' ? 'danger' : 'simple',
    }
  }

  if (statements.length === 1 && getSqlType(statements[0]) === 'SELECT' && config.autoLimit > 0) {
    const statement = statements[0]
    if (!isExplain(statement) && !isSelectInto(statement) && !dialect.hasLimitClause(statement)) {
      return {
        allowed: true,
        modified: true,
        modifiedSql: dialect.buildLimit(statement, config.autoLimit, 0),
        modifyReason: `已自动限制为前 ${config.autoLimit} 条`,
      }
    }
  }

  return { allowed: true }
}

// ===== 辅助函数 =====

type RiskLevel = 'warning' | 'danger'

interface StatementRisk {
  level: RiskLevel
  message: string
}

const MUTATING_KEYWORDS = /\b(?:INSERT|UPDATE|DELETE|MERGE|REPLACE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE)\b/i

/** 去掉字符串、标识符和注释，避免把其中的关键字识别为操作 */
function stripCommentsAndStrings(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/`(?:[^`]|``)*`/g, '``')
    .replace(/\[(?:[^\]]|\]\])*\]/g, '[]')
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}

/** MVP 仅按通用分号拆分，字符串和注释中的分号已被移除 */
function splitStatementsForAnalysis(sql: string): string[] {
  return stripCommentsAndStrings(sql)
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean)
}

function isMutatingStatement(statement: string): boolean {
  return MUTATING_KEYWORDS.test(statement)
}

function analyzeStatementRisk(statement: string): StatementRisk | null {
  const destructiveDdl = statement.match(/\b(DROP|TRUNCATE)\b/i)
  if (destructiveDdl) {
    return {
      level: 'danger',
      message: `检测到 ${destructiveDdl[1].toUpperCase()} 操作，此操作可能无法恢复，确认执行？`,
    }
  }

  const dataChange = statement.match(/\b(UPDATE|DELETE)\b/i)
  if (dataChange) {
    const action = dataChange[1].toUpperCase()
    if (!/\bWHERE\b/i.test(statement)) {
      return {
        level: 'danger',
        message: `检测到无 WHERE 条件的 ${action}，可能影响全表数据，确认执行？`,
      }
    }
    return {
      level: 'warning',
      message: `检测到 ${action} 数据操作，确认执行？`,
    }
  }

  const structuralChange = statement.match(/\b(ALTER|GRANT|REVOKE)\b/i)
  if (structuralChange) {
    return {
      level: 'warning',
      message: `检测到 ${structuralChange[1].toUpperCase()} 操作，确认执行？`,
    }
  }

  return null
}

function getHighestRisk(statements: string[]): StatementRisk | null {
  let highest: StatementRisk | null = null
  for (const statement of statements) {
    const risk = analyzeStatementRisk(statement)
    if (!risk) continue
    if (risk.level === 'danger') return risk
    highest = risk
  }
  return highest
}

/** 是否是 EXPLAIN 语句 */
function isExplain(sql: string): boolean {
  return /^EXPLAIN\b/i.test(sql.trim())
}

/** 是否是 SELECT INTO */
function isSelectInto(sql: string): boolean {
  return /\bINTO\b/i.test(sql.split(/\bFROM\b/i)[0] || '')
}

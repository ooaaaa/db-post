/**
 * PostgreSQL DDL 生成
 */

import type { Connection } from '../types'
import { request } from '../../api/client'

interface RawSQLResponse {
  rows: Record<string, unknown>[]
}

function buildConnectionParams(conn: Connection) {
  if (conn.dbType !== 'postgres') throw new Error('非 postgres 连接')
  return { host: conn.host, port: conn.port, database: conn.database, user: conn.user, password: conn.password }
}

async function query(conn: Connection, sql: string): Promise<RawSQLResponse> {
  return request<RawSQLResponse>('api/postgres/sql', { connection: buildConnectionParams(conn), sql })
}

/** 获取表 DDL（近似还原） */
export async function fetchDDL(conn: Connection, table: string, schema = 'public'): Promise<string> {
  // 获取列信息
  const colResult = await query(conn, `
    SELECT
      c.column_name AS name,
      c.data_type || CASE WHEN c.character_maximum_length IS NOT NULL THEN '(' || c.character_maximum_length || ')' ELSE '' END AS type,
      c.is_nullable = 'YES' AS nullable,
      c.column_default AS default_value
    FROM information_schema.columns c
    WHERE c.table_schema = '${schema}' AND c.table_name = '${table}'
    ORDER BY c.ordinal_position
  `)

  const lines = colResult.rows.map((c) => {
    let line = `  "${c.name}" ${c.type}`
    if (!c.nullable) line += ' NOT NULL'
    if (c.default_value) line += ` DEFAULT ${c.default_value}`
    return line
  })

  // 获取主键
  const pkResult = await query(conn, `
    SELECT array_to_string(array_agg(kcu.column_name ORDER BY kcu.ordinal_position), ', ') AS pk_cols
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
    WHERE tc.table_schema = '${schema}' AND tc.table_name = '${table}' AND tc.constraint_type = 'PRIMARY KEY'
  `)
  const pkCols = pkResult.rows[0]?.pk_cols as string
  if (pkCols) {
    lines.push(`  PRIMARY KEY (${pkCols})`)
  }

  return schema === 'public'
    ? `CREATE TABLE "${table}" (\n${lines.join(',\n')}\n);`
    : `CREATE TABLE "${schema}"."${table}" (\n${lines.join(',\n')}\n);`
}

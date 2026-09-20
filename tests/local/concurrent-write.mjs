// SQLite 并发写入探测
// 用法: node tests/local/concurrent-write.mjs <baseUrl> <token> <dbPath> [并发数]
const [, , baseUrl, token, dbPath, countArg] = process.argv
const count = Number(countArg || 10)

const results = await Promise.all(
  Array.from({ length: count }, (_, i) =>
    fetch(`${baseUrl}/api/sql/sqlite`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        connection: { path: dbPath },
        sql: `INSERT INTO t(name) VALUES('conc${i}')`,
      }),
    })
      .then((res) => res.json())
      .catch((err) => ({ ok: false, error: { message: err.message } })),
  ),
)

const okCount = results.filter((r) => r.ok).length
const errors = results.filter((r) => !r.ok).map((r) => r.error?.message ?? 'unknown')

console.log(JSON.stringify({ total: count, ok: okCount, failed: count - okCount, errors: errors.slice(0, 3) }))
process.exit(0)

/**
 * Neo4j 特殊类型到普通 JSON 的序列化
 * 独立于驱动，便于单测
 */

/** Neo4j Integer 的 64 位表示 */
interface Neo4jInteger {
  low: number
  high: number
}

function isNeo4jInteger(value: object): value is Neo4jInteger {
  return 'low' in value && 'high' in value
}

/** 把 Neo4j Integer 转为 number，超出安全范围时转字符串 */
function serializeInteger(int: Neo4jInteger): number | string {
  // 用 BigInt 精确还原 64 位有符号整数
  const value = (BigInt(int.high) << 32n) | BigInt(int.low >>> 0)
  if (value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(value)
  }
  return value.toString()
}

/** 递归展开属性对象 */
function serializeProperties(props: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(props).map(([k, v]) => [k, serializeNeo4jValue(v)]))
}

/** 将 Neo4j 返回值序列化为普通 JSON 可表达的结构 */
export function serializeNeo4jValue(value: unknown): unknown {
  if (value === null || value === undefined) return null

  if (Array.isArray(value)) return value.map(serializeNeo4jValue)

  if (typeof value !== 'object') return value

  if (isNeo4jInteger(value)) return serializeInteger(value)

  // Node
  if ('labels' in value && 'properties' in value) {
    const node = value as { identity: unknown; labels: string[]; properties: Record<string, unknown> }
    return {
      _id: serializeNeo4jValue(node.identity),
      _labels: node.labels,
      ...serializeProperties(node.properties),
    }
  }

  // Relationship
  if ('type' in value && 'start' in value && 'end' in value && 'properties' in value) {
    const rel = value as {
      identity: unknown
      type: string
      start: unknown
      end: unknown
      properties: Record<string, unknown>
    }
    return {
      _id: serializeNeo4jValue(rel.identity),
      _type: rel.type,
      _startId: serializeNeo4jValue(rel.start),
      _endId: serializeNeo4jValue(rel.end),
      ...serializeProperties(rel.properties),
    }
  }

  // Path
  if ('segments' in value) {
    const path = value as { segments: Array<{ start: unknown; relationship: unknown; end: unknown }> }
    const nodes: unknown[] = []
    const relationships: unknown[] = []
    for (const seg of path.segments) {
      nodes.push(serializeNeo4jValue(seg.start))
      relationships.push(serializeNeo4jValue(seg.relationship))
    }
    if (path.segments.length > 0) {
      nodes.push(serializeNeo4jValue(path.segments[path.segments.length - 1].end))
    }
    return { nodes, relationships }
  }

  // 普通对象，如 Point、Duration 等，递归展开字段
  return serializeProperties(value as Record<string, unknown>)
}

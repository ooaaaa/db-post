/**
 * Kafka offset 计算
 * 纯函数，与 kafkajs 解耦，便于单测
 */

/** 分区的位点区间 */
export interface PartitionOffsets {
  partition: number
  low: string
  high: string
}

/** 计算 peek 的起始 offset：从末尾回退 count 条，不早于最早位点 */
export function computePeekOffset(low: string, high: string, count: number): string {
  const lowNum = BigInt(low)
  const highNum = BigInt(high)
  const target = highNum - BigInt(count)
  return (target < lowNum ? lowNum : target).toString()
}

/** 拉取区间：起点、终点（不含）和实际条数 */
export interface PullRange {
  start: string
  end: string
  count: number
}

/**
 * 计算拉取区间
 * 起点被裁剪到 [low, high]，终点不超过 high
 */
export function computePullRange(low: string, high: string, requested: string, count: number): PullRange {
  const lowNum = BigInt(low)
  const highNum = BigInt(high)
  let start = BigInt(requested)

  if (start < lowNum) start = lowNum
  if (start > highNum) start = highNum

  let end = start + BigInt(count)
  if (end > highNum) end = highNum

  return { start: start.toString(), end: end.toString(), count: Number(end - start) }
}

/** 限制单次拉取条数在 [1, max] 内 */
export function clampCount(value: unknown, max = 100): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1) return 10
  return Math.min(Math.floor(n), max)
}

/** 在分区位点列表中查找指定分区 */
export function findPartition(offsets: PartitionOffsets[], partition: number): PartitionOffsets | undefined {
  return offsets.find((o) => o.partition === partition)
}

/** 判断某个分区是否为空（无消息） */
export function isEmptyPartition(offsets: PartitionOffsets): boolean {
  return BigInt(offsets.low) >= BigInt(offsets.high)
}

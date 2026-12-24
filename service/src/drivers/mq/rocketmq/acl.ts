/**
 * RocketMQ ACL v1 请求签名
 *
 * 算法取自 apache/rocketmq release-5.3.1：
 *   AclClientRPCHook#doBeforeRequest
 *   AclUtils#combineRequestContent
 *   AclSigner#calSignature
 *
 * 步骤：
 *   1. extFields 写入 AccessKey
 *   2. 按 key 字典序排序，拼接所有值（排除 Signature）
 *   3. 追加 body 字节
 *   4. HMAC-SHA1(secretKey) 后 Base64 编码，写入 Signature
 */

import { createHmac } from 'node:crypto'

/** ACL 字段名，与 Java 侧 SessionCredentials 一致 */
export const ACCESS_KEY_FIELD = 'AccessKey'
export const SIGNATURE_FIELD = 'Signature'

/** ACL 凭证 */
export interface AclCredentials {
  accessKey: string
  secretKey: string
}

/**
 * 对请求字段签名
 * 返回包含 AccessKey 与 Signature 的新字段对象，不修改入参
 */
export function signExtFields(
  fields: Record<string, string>,
  body: Buffer | null | undefined,
  credentials: AclCredentials,
): Record<string, string> {
  const base: Record<string, string> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (key === SIGNATURE_FIELD) continue
    base[key] = value
  }
  base[ACCESS_KEY_FIELD] = credentials.accessKey

  const values = Object.keys(base)
    .sort()
    .map((key) => base[key])
    .join('')

  const content =
    body && body.length > 0
      ? Buffer.concat([Buffer.from(values, 'utf-8'), body])
      : Buffer.from(values, 'utf-8')

  const signature = createHmac('sha1', credentials.secretKey).update(content).digest('base64')
  return { ...base, [SIGNATURE_FIELD]: signature }
}

/** 从连接参数提取 ACL 凭证，未同时提供 accessKey 与 secretKey 时返回 null */
export function aclCredentialsOf(
  accessKey: string | null | undefined,
  secretKey: string | null | undefined,
): AclCredentials | null {
  if (!accessKey || !secretKey) return null
  return { accessKey, secretKey }
}

/**
 * RocketMQ ACL 签名单测
 * 官方向量来自 apache/rocketmq release-5.3.1 AclSignerTest
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { signExtFields } from '../../../src/drivers/mq/rocketmq/acl.js'

describe('signExtFields', () => {
  it('与官方 AclSigner 向量一致', () => {
    // 空 accessKey + 排序后值拼接为 "RocketMQ"，等价于 AclSigner.calSignature("RocketMQ", "12345678")
    const signed = signExtFields({ b: 'MQ', a: 'Rocket' }, null, { accessKey: '', secretKey: '12345678' })
    assert.equal(signed.Signature, 'IUc8rrO/0gDch8CjObLQsW2rsiA=')
  })

  it('写入 AccessKey 并保留原字段', () => {
    const signed = signExtFields({ topic: 'T' }, null, { accessKey: 'ak', secretKey: 'sk' })
    assert.equal(signed.AccessKey, 'ak')
    assert.equal(signed.topic, 'T')
    assert.ok(signed.Signature.length > 0)
  })

  it('body 参与签名', () => {
    const withoutBody = signExtFields({ topic: 'T' }, null, { accessKey: 'ak', secretKey: 'sk' })
    const withBody = signExtFields({ topic: 'T' }, Buffer.from('hello', 'utf-8'), {
      accessKey: 'ak',
      secretKey: 'sk',
    })
    assert.notEqual(withBody.Signature, withoutBody.Signature)
  })

  it('重复签名时排除旧 Signature，结果稳定', () => {
    const first = signExtFields({ topic: 'T' }, null, { accessKey: 'ak', secretKey: 'sk' })
    const second = signExtFields(first, null, { accessKey: 'ak', secretKey: 'sk' })
    assert.equal(second.Signature, first.Signature)
  })

  it('不修改入参', () => {
    const fields = { topic: 'T' }
    signExtFields(fields, null, { accessKey: 'ak', secretKey: 'sk' })
    assert.deepEqual(fields, { topic: 'T' })
  })
})

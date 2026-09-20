/**
 * RocketMQ 路由与寻址辅助函数单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  masterAddr,
  collectMasterAddrs,
  collectRouteMasterAddrs,
  collectWritableQueues,
  collectReadableQueues,
  type TopicRouteData,
  type ClusterInfo,
} from '../../../src/drivers/mq/rocketmq/types.js'

/** 权限位：读 4，写 2，读写 6 */
const PERM_RW = 6
const PERM_READ_ONLY = 4
const PERM_WRITE_ONLY = 2

const route: TopicRouteData = {
  brokerDatas: [
    { brokerName: 'broker-a', brokerAddrs: { '0': '10.0.0.1:10911', '1': '10.0.0.2:10911' } },
    { brokerName: 'broker-b', brokerAddrs: { '0': '10.0.0.3:10911' } },
  ],
  queueDatas: [
    { brokerName: 'broker-a', readQueueNums: 2, writeQueueNums: 2, perm: PERM_RW },
    { brokerName: 'broker-b', readQueueNums: 1, writeQueueNums: 1, perm: PERM_RW },
  ],
}

describe('masterAddr', () => {
  it('取 brokerId 为 0 的地址', () => {
    assert.equal(masterAddr({ brokerName: 'b', brokerAddrs: { '0': 'a:1', '1': 'b:1' } }), 'a:1')
  })

  it('没有 master 时返回 null', () => {
    assert.equal(masterAddr({ brokerName: 'b', brokerAddrs: { '1': 'b:1' } }), null)
  })

  it('brokerAddrs 为空时返回 null', () => {
    assert.equal(masterAddr({ brokerName: 'b', brokerAddrs: {} }), null)
  })
})

describe('collectMasterAddrs', () => {
  it('收集集群内所有 master', () => {
    const cluster: ClusterInfo = {
      brokerAddrTable: {
        'broker-a': { brokerName: 'broker-a', brokerAddrs: { '0': '10.0.0.1:10911', '1': '10.0.0.2:10911' } },
        'broker-b': { brokerName: 'broker-b', brokerAddrs: { '0': '10.0.0.3:10911' } },
      },
    }
    assert.deepEqual(collectMasterAddrs(cluster).sort(), ['10.0.0.1:10911', '10.0.0.3:10911'])
  })

  it('跳过没有 master 的 broker', () => {
    const cluster: ClusterInfo = {
      brokerAddrTable: {
        'broker-a': { brokerName: 'broker-a', brokerAddrs: { '1': '10.0.0.2:10911' } },
      },
    }
    assert.deepEqual(collectMasterAddrs(cluster), [])
  })

  it('空集群返回空数组', () => {
    assert.deepEqual(collectMasterAddrs({}), [])
  })
})

describe('collectRouteMasterAddrs', () => {
  it('从路由中收集 master', () => {
    assert.deepEqual(collectRouteMasterAddrs(route), ['10.0.0.1:10911', '10.0.0.3:10911'])
  })

  it('无 brokerDatas 返回空数组', () => {
    assert.deepEqual(collectRouteMasterAddrs({}), [])
  })
})

describe('collectWritableQueues', () => {
  it('按 writeQueueNums 展开队列', () => {
    const queues = collectWritableQueues(route)
    assert.equal(queues.length, 3)
    assert.deepEqual(
      queues.map((q) => `${q.brokerName}-${q.queueId}`),
      ['broker-a-0', 'broker-a-1', 'broker-b-0'],
    )
  })

  it('队列携带 broker 地址', () => {
    const queues = collectWritableQueues(route)
    assert.equal(queues[0].brokerAddr, '10.0.0.1:10911')
    assert.equal(queues[2].brokerAddr, '10.0.0.3:10911')
  })

  it('只读队列被排除', () => {
    const readOnly: TopicRouteData = {
      brokerDatas: route.brokerDatas,
      queueDatas: [{ brokerName: 'broker-a', readQueueNums: 2, writeQueueNums: 2, perm: PERM_READ_ONLY }],
    }
    assert.deepEqual(collectWritableQueues(readOnly), [])
  })

  it('只写队列被保留', () => {
    const writeOnly: TopicRouteData = {
      brokerDatas: route.brokerDatas,
      queueDatas: [{ brokerName: 'broker-a', readQueueNums: 2, writeQueueNums: 2, perm: PERM_WRITE_ONLY }],
    }
    assert.equal(collectWritableQueues(writeOnly).length, 2)
  })

  it('broker 没有 master 时其队列被跳过', () => {
    const noMaster: TopicRouteData = {
      brokerDatas: [{ brokerName: 'broker-x', brokerAddrs: { '1': '10.0.0.9:10911' } }],
      queueDatas: [{ brokerName: 'broker-x', readQueueNums: 4, writeQueueNums: 4, perm: PERM_RW }],
    }
    assert.deepEqual(collectWritableQueues(noMaster), [])
  })

  it('队列名在路由中找不到对应 broker 时被跳过', () => {
    const mismatch: TopicRouteData = {
      brokerDatas: route.brokerDatas,
      queueDatas: [{ brokerName: 'broker-unknown', readQueueNums: 1, writeQueueNums: 1, perm: PERM_RW }],
    }
    assert.deepEqual(collectWritableQueues(mismatch), [])
  })
})

describe('collectReadableQueues', () => {
  it('按 readQueueNums 展开队列', () => {
    const queues = collectReadableQueues(route)
    assert.equal(queues.length, 3)
    assert.deepEqual(
      queues.map((q) => q.queueId),
      [0, 1, 0],
    )
  })

  it('只写队列被排除', () => {
    const writeOnly: TopicRouteData = {
      brokerDatas: route.brokerDatas,
      queueDatas: [{ brokerName: 'broker-a', readQueueNums: 2, writeQueueNums: 2, perm: PERM_WRITE_ONLY }],
    }
    assert.deepEqual(collectReadableQueues(writeOnly), [])
  })

  it('读写队列数不同时按 readQueueNums 计算', () => {
    const asymmetric: TopicRouteData = {
      brokerDatas: [{ brokerName: 'broker-a', brokerAddrs: { '0': 'a:1' } }],
      queueDatas: [{ brokerName: 'broker-a', readQueueNums: 4, writeQueueNums: 2, perm: PERM_RW }],
    }
    assert.equal(collectReadableQueues(asymmetric).length, 4)
    assert.equal(collectWritableQueues(asymmetric).length, 2)
  })
})

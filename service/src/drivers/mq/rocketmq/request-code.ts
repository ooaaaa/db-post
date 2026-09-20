/**
 * RocketMQ RequestCode 常量
 * 取自 apache/rocketmq release-5.3.1
 * remoting/src/main/java/org/apache/rocketmq/remoting/protocol/RequestCode.java
 */

export const RequestCode = {
  SEND_MESSAGE: 10,
  PULL_MESSAGE: 11,
  QUERY_MESSAGE: 12,
  UPDATE_AND_CREATE_TOPIC: 17,
  SEARCH_OFFSET_BY_TIMESTAMP: 29,
  GET_MAX_OFFSET: 30,
  GET_MIN_OFFSET: 31,
  VIEW_MESSAGE_BY_ID: 33,
  GET_ROUTEINFO_BY_TOPIC: 105,
  GET_BROKER_CLUSTER_INFO: 106,
  GET_ALL_SUBSCRIPTIONGROUP_CONFIG: 201,
  GET_TOPIC_STATS_INFO: 202,
  GET_ALL_TOPIC_LIST_FROM_NAMESERVER: 206,
  GET_CONSUME_STATS: 208,
  DELETE_TOPIC_IN_BROKER: 215,
  DELETE_TOPIC_IN_NAMESRV: 216,
  INVOKE_BROKER_TO_RESET_OFFSET: 222,
  SEND_MESSAGE_V2: 310,
} as const

/** 响应码：0 表示成功，其余为错误 */
export const ResponseCode = {
  SUCCESS: 0,
  TOPIC_NOT_EXIST: 17,
  PULL_NOT_FOUND: 19,
  PULL_RETRY_IMMEDIATELY: 20,
  PULL_OFFSET_MOVED: 21,
  QUERY_NOT_FOUND: 22,
  SUBSCRIPTION_NOT_EXIST: 23,
} as const

/** 客户端语言标识，服务端用于统计 */
export const LANGUAGE_CODE_OTHER = 'OTHER'

/** 客户端版本号，取一个 5.x 兼容值 */
export const CLIENT_VERSION = 439

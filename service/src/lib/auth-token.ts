/**
 * 鉴权 Token 配置
 * 固定 Token，来源为环境变量 DBX_TOKEN
 *
 * 不提供默认值：未配置时返回 null，由调用方拒绝启动，
 * 避免出现「所有人共用一个公开 Token」的实例
 */

/** 建议的最小 Token 长度 */
export const MIN_TOKEN_LENGTH = 8

/** 生成随机 Token 的命令，错误提示里直接给用户抄 */
export const TOKEN_GENERATE_HINT = 'DBX_TOKEN=$(openssl rand -hex 16) db-post'

/** Token 解析结果 */
export interface AuthTokenConfig {
  /** 解析后的 Token；null 表示未配置 */
  token: string | null
  /** 启动时打印的告警文案 */
  warnings: string[]
}

/**
 * 从环境变量解析 Token
 * 纯函数，便于单测；不读取全局状态
 *
 * 首尾空白会自动去除，避免环境变量换行导致 Web 端永远登录失败
 */
export function resolveAuthToken(env: NodeJS.ProcessEnv = process.env): AuthTokenConfig {
  const raw = env.DBX_TOKEN ?? ''
  const token = raw.trim()
  const warnings: string[] = []

  if (raw !== '' && token !== '' && raw !== token) {
    warnings.push('DBX_TOKEN 首尾包含空白字符，已自动去除；建议重新设置环境变量')
  }

  // 未配置或只含空白：不回退默认值，交给调用方拒绝启动
  if (token === '') {
    warnings.push(`未设置 DBX_TOKEN，服务拒绝启动；请设置至少 ${MIN_TOKEN_LENGTH} 位随机字符串`)
    return { token: null, warnings }
  }

  if (token.length < MIN_TOKEN_LENGTH) {
    warnings.push(`Token 长度不足 ${MIN_TOKEN_LENGTH} 位，建议使用更长 Token`)
  }
  if (/\s/.test(token)) {
    warnings.push('Token 内部包含空白字符，客户端可能无法正确传递')
  }

  return { token, warnings }
}

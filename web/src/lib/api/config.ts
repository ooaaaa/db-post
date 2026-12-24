/**
 * 前端 API 基础配置
 * 单独成文件，避免请求层与会话模块互相引用
 */

/** API 基础地址（去掉尾部斜杠，避免手写拼接出现 //api） */
const rawBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3901'
export const API_BASE = rawBase.replace(/\/+$/, '') || 'http://localhost:3901'

/** localStorage 中保存访问 Token 的键名 */
export const TOKEN_KEY = 'db_post_token'

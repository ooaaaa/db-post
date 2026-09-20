/**
 * fetch 拦截工具
 * 用于测试基于 fetch 的驱动（Elasticsearch、HBase、RabbitMQ）
 */

/** 被捕获的请求记录 */
export interface CapturedRequest {
  url: string
  method: string
  headers: Record<string, string>
  body: string | null
}

/** 单条 mock 响应定义 */
export interface MockResponse {
  status?: number
  /** JSON 响应体，与 text 互斥 */
  json?: unknown
  /** 纯文本响应体，与 json 互斥 */
  text?: string
  /** 额外响应头 */
  headers?: Record<string, string>
  /** 直接抛出的错误，用于模拟网络失败 */
  throws?: Error
}

/** 路由匹配器：按顺序匹配第一个满足条件的规则 */
export interface MockRoute {
  /** URL 需要包含的子串，或自定义判断函数 */
  match: string | ((req: CapturedRequest) => boolean)
  method?: string
  response: MockResponse
}

export interface FetchMock {
  /** 按调用顺序记录的全部请求 */
  readonly calls: CapturedRequest[]
  /** 恢复原始 fetch */
  restore(): void
}

function buildResponse(mock: MockResponse): Response {
  const status = mock.status ?? 200
  const headers = new Headers(mock.headers ?? {})

  if (mock.text !== undefined) {
    if (!headers.has('content-type')) headers.set('content-type', 'text/plain')
    return new Response(mock.text, { status, headers })
  }

  if (mock.json !== undefined) {
    if (!headers.has('content-type')) headers.set('content-type', 'application/json')
    return new Response(JSON.stringify(mock.json), { status, headers })
  }

  // 204 等无响应体场景
  return new Response(null, { status, headers })
}

function matches(route: MockRoute, req: CapturedRequest): boolean {
  if (route.method && route.method.toUpperCase() !== req.method) return false
  if (typeof route.match === 'function') return route.match(req)
  return req.url.includes(route.match)
}

/**
 * 替换全局 fetch，按 routes 顺序匹配返回 mock 响应。
 * 未命中任何规则时抛错，避免测试静默通过。
 */
export function mockFetch(routes: MockRoute[]): FetchMock {
  const original = globalThis.fetch
  const calls: CapturedRequest[] = []

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    const headers: Record<string, string> = {}
    if (init?.headers) {
      for (const [k, v] of new Headers(init.headers as HeadersInit)) headers[k.toLowerCase()] = v
    }

    const body = typeof init?.body === 'string' ? init.body : null
    const req: CapturedRequest = { url, method, headers, body }
    calls.push(req)

    const route = routes.find((r) => matches(r, req))
    if (!route) {
      throw new Error(`mockFetch 未匹配到规则: ${method} ${url}`)
    }
    if (route.response.throws) throw route.response.throws

    return buildResponse(route.response)
  }) as typeof globalThis.fetch

  return {
    calls,
    restore() {
      globalThis.fetch = original
    },
  }
}

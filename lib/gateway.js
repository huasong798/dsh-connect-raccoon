/**
 * The 商汤小浣熊 model gateway: endpoint constants, request headers and the
 * authenticated model-catalog read. Pure Node so it is unit-testable.
 */

import { normalizeModelCatalog } from './catalog.js'

export const RACCOON_API_BASE = 'https://xiaohuanxiong.com/api/web/llm/v2'
export const RACCOON_CATALOG_ENDPOINT = `${RACCOON_API_BASE}/model_catalog`
export const RACCOON_CHAT_ENDPOINT = `${RACCOON_API_BASE}/chat/completions`
export const DEFAULT_CATALOG_TIMEOUT_MS = 20_000

/** A gateway or catalog problem the user can act on; `code` is stable, `message` is safe to show. */
export class RaccoonGatewayError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'RaccoonGatewayError'
    this.code = code
  }
}

/**
 * Headers every Raccoon gateway request carries. An organization account adds
 * `X-Org-Code`, exactly as the desktop client does for queries and billing.
 */
export function raccoonRequestHeaders(credentials, accept = 'application/json') {
  const headers = { Authorization: `Bearer ${credentials.accessToken}`, Accept: accept }
  if (credentials.orgCode !== undefined) headers['X-Org-Code'] = credentials.orgCode
  return headers
}

/**
 * Fetch and normalize the live, account-owned Raccoon chat catalog.
 * @param credentials - `{ accessToken, orgCode }` from `readRaccoonCredentials`.
 * @param options - `fetchImpl` and `timeoutMs` overrides for tests and tuning.
 * @returns the normalized chat models, never empty.
 */
export async function fetchRaccoonCatalog(credentials, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_CATALOG_TIMEOUT_MS
  let response
  try {
    response = await fetchImpl(RACCOON_CATALOG_ENDPOINT, {
      method: 'GET',
      redirect: 'error',
      headers: raccoonRequestHeaders(credentials),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new RaccoonGatewayError(
        `商汤小浣熊模型目录请求超时（${Math.round(timeoutMs / 1000)} 秒）。`,
        'catalog-timeout',
      )
    }
    throw new RaccoonGatewayError('无法连接商汤小浣熊模型目录。请检查网络后重试。', 'catalog-unreachable')
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new RaccoonGatewayError(
        `商汤小浣熊登录状态未被接受（HTTP ${response.status}）。请打开桌面端重新登录。`,
        'catalog-unauthorized',
      )
    }
    throw new RaccoonGatewayError(`商汤小浣熊模型目录请求失败（HTTP ${response.status}）。`, 'catalog-http')
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new RaccoonGatewayError('商汤小浣熊模型目录响应不是有效的 JSON。', 'catalog-invalid-json')
  }
  const models = normalizeModelCatalog(payload)
  if (models.length === 0) throw new RaccoonGatewayError('商汤小浣熊模型目录中没有可用的聊天模型。', 'catalog-empty')
  return models
}

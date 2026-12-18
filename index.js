/**
 * DSH Connect Raccoon — use the models included with the locally signed-in
 * 商汤小浣熊 (Raccoon Work) desktop app through DeepSeek Harness.
 *
 * The plugin reads the desktop app's existing login from its own auth file and
 * calls the same first-party model gateway the app uses. It never bundles or
 * re-shares credentials, and every request is billed to the local account.
 *
 * Connectivity verified against DSH 0.3.0-rc.3 and 商汤小浣熊 desktop 1.3.3.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createProvider } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'

import {
  defaultThinkingEffortOf,
  modelBadgeOf,
  modelDisplayName,
  modelInputModalities,
  normalizeModelCatalog,
  thinkingLevelMapOf,
} from './lib/catalog.js'
import { FALLBACK_MODELS } from './lib/fallback-models.js'

export const name = 'dsh-connect-raccoon'
export const inject = ['llm']

export const RACCOON_PROVIDER = 'raccoon'
export const RACCOON_PROVIDER_NAME = '商汤小浣熊'
export const RACCOON_API_BASE = 'https://xiaohuanxiong.com/api/web/llm/v2'
export const RACCOON_AUTH_FILE_ENV = 'DSH_CONNECT_RACCOON_AUTH_FILE'
export const RACCOON_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000

const CATALOG_ENDPOINT = `${RACCOON_API_BASE}/model_catalog`
const CATALOG_TIMEOUT_MS = 20_000
const MAX_AUTH_FILE_BYTES = 256 * 1024
const MAX_TOKEN_CHARS = 64 * 1024

/** The desktop app's normal per-user credential location. */
export function defaultRaccoonAuthFile(home = os.homedir()) {
  return path.join(home, '.office-raccoon', 'agent', 'config', 'auth.json')
}

/** Credential path: explicit environment override, otherwise the app default. */
export function resolveRaccoonAuthFile(env = process.env, home = os.homedir()) {
  const configured = typeof env[RACCOON_AUTH_FILE_ENV] === 'string' ? env[RACCOON_AUTH_FILE_ENV].trim() : ''
  return configured ? path.resolve(configured) : defaultRaccoonAuthFile(home)
}

/** Read the desktop app's existing access token; never log or return it in diagnostics. */
export function readRaccoonAccessToken(authFile = resolveRaccoonAuthFile()) {
  let text
  try {
    const stat = fs.statSync(authFile)
    if (!stat.isFile() || stat.size > MAX_AUTH_FILE_BYTES) throw new Error('AUTH_FILE_INVALID')
    text = fs.readFileSync(authFile, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new Error('未找到商汤小浣熊登录凭据。请先启动并登录商汤小浣熊桌面端，然后重试。')
    }
    throw new Error('商汤小浣熊登录凭据无法读取或格式无效。请在桌面端重新登录后重试。')
  }

  let document
  try {
    document = JSON.parse(text)
  } catch {
    throw new Error('商汤小浣熊登录凭据不是有效的 JSON。请在桌面端重新登录后重试。')
  }
  const candidate = document?.access_token || document?.token || document?.auth_token
  if (typeof candidate !== 'string') {
    throw new Error('商汤小浣熊登录凭据缺少访问令牌。请在桌面端重新登录后重试。')
  }
  const token = candidate.trim()
  if (token === '' || token.length > MAX_TOKEN_CHARS || /\s/.test(token)) {
    throw new Error('商汤小浣熊登录凭据中的访问令牌无效。请在桌面端重新登录后重试。')
  }
  if (jwtExpired(token)) {
    throw new Error('商汤小浣熊登录已过期。请打开桌面端重新登录，再回到 DSH 重试。')
  }
  return token
}

/** Local expiry check only; signature and authorization remain the server's decision. */
function jwtExpired(token) {
  try {
    const part = token.split('.')[1]
    if (!part) return false
    const payload = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64url').toString('utf8'))
    return typeof payload?.exp === 'number' && Number.isFinite(payload.exp) && payload.exp * 1000 <= Date.now() + 30_000
  } catch {
    return false
  }
}

/** Fetch and normalize the live, account-owned Raccoon chat catalog. */
export async function fetchRaccoonCatalog(token, fetchImpl = fetch) {
  let response
  try {
    response = await fetchImpl(CATALOG_ENDPOINT, {
      method: 'GET',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
    })
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error('商汤小浣熊模型目录请求超时（20 秒）。')
    }
    throw new Error('无法连接商汤小浣熊模型目录。请检查网络后重试。')
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(`商汤小浣熊登录状态未被接受（HTTP ${response.status}）。请打开桌面端重新登录。`)
    }
    throw new Error(`商汤小浣熊模型目录请求失败（HTTP ${response.status}）。`)
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('商汤小浣熊模型目录响应不是有效的 JSON。')
  }
  const models = normalizeModelCatalog(payload)
  if (models.length === 0) throw new Error('商汤小浣熊模型目录中没有可用的聊天模型。')
  return models
}

const NO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/** Convert one normalized Raccoon entry into the descriptor consumed by pi-ai. */
export function toPiModel(model) {
  const thinkingLevelMap = thinkingLevelMapOf(model.thinking)
  return {
    id: model.id,
    name: modelDisplayName(model),
    api: 'openai-completions',
    provider: RACCOON_PROVIDER,
    baseUrl: RACCOON_API_BASE,
    input: modelInputModalities(model),
    cost: NO_COST,
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    reasoning: thinkingLevelMap !== undefined,
    ...thinkingLevelMap === undefined ? {} : { thinkingLevelMap },
    compat: {
      // Raccoon's gateway speaks OpenAI chat completions, not OpenAI's
      // account-hosted Responses/Stores API. Keep plain `system` messages and
      // `max_tokens`, which its desktop runtime also sends.
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsReasoningEffort: thinkingLevelMap !== undefined,
      supportsUsageInStreaming: true,
      maxTokensField: 'max_tokens',
    },
  }
}

/** Inert pi-ai credential plane: only the local Raccoon login is used. */
const INERT_AUTH = {
  credentials: {
    async read() { return undefined },
    async list() { return [] },
    async modify() { throw new Error('dsh-connect-raccoon: the raccoon route has no pi-ai credential lifecycle') },
    async delete() {},
  },
  authContext: {
    async env() { return undefined },
    async fileExists() { return false },
  },
}

const REQUEST_IMAGE_BUDGETS = {
  maxRequestImages: 1_000_000,
  imageOffloadCountQuantum: 1_000_000,
  maxRequestImageBytes: 20_971_520,
  requestImagePixelBudget: 4_194_304,
  requestImageMaxBytes: 1_048_576,
  maxImageBytes: 1_048_576,
  requestImageBudgetCount: 14,
}

/**
 * PiAiAdapter subclass that adds catalog-backed badges and per-model default
 * thinking tiers while leaving transport/stream conversion to the host's
 * maintained pi-ai adapter.
 */
class RaccoonAdapter extends PiAiAdapter {
  constructor(config, getModel) {
    super(config)
    this.getModel = getModel
  }

  async listModels(provider) {
    const models = await super.listModels(provider)
    return models.map(model => {
      const badge = modelBadgeOf(this.getModel(model.id))
      return badge === undefined ? model : { ...model, badge }
    })
  }

  async resolveModel(provider, model, signal) {
    return this.withDefaultEffort(await super.resolveModel(provider, model, signal))
  }

  async prepareCall(provider, model, signal) {
    const call = await super.prepareCall(provider, model, signal)
    return { ...call, model: this.withDefaultEffort(call.model) }
  }

  withDefaultEffort(info) {
    const effort = defaultThinkingEffortOf(this.getModel(info.id)?.thinking)
    if (effort === undefined || info.reasoning === undefined) return info
    if (!info.reasoning.efforts.some(item => item.id === effort)) return info
    if (info.reasoning.defaultEffort === effort) return info
    return { ...info, reasoning: { ...info.reasoning, defaultEffort: effort } }
  }
}

/**
 * Build the provider + adapter pair. Exported for focused unit tests; production
 * callers use apply() below.
 */
export function createRaccoonAdapter(options) {
  const getModels = options.getModels
  const resolveToken = options.resolveToken ?? readRaccoonAccessToken

  const buildModels = () => getModels().map(toPiModel)
  const baseProvider = createProvider({
    id: RACCOON_PROVIDER,
    name: RACCOON_PROVIDER_NAME,
    auth: {
      apiKey: {
        name: '商汤小浣熊桌面端登录令牌',
        async resolve({ credential }) {
          const key = credential?.key
          return typeof key !== 'string' || key === ''
            ? undefined
            : { auth: { apiKey: key }, source: RACCOON_PROVIDER_NAME }
        },
      },
    },
    models: buildModels(),
    api: openAICompletionsApi(),
  })
  // getModels is read live, so a catalog refresh is visible on the next call.
  const provider = { ...baseProvider, getModels: () => buildModels() }
  const profile = {
    provider: RACCOON_PROVIDER,
    displayName: RACCOON_PROVIDER_NAME,
    streamIdleTimeoutMs: 300_000,
    retryPolicy: resolveRetryPolicy(undefined, 'dsh-connect-raccoon retryPolicy'),
    configuredMaxTokens: new Map(),
    modelErrors: new Map(),
    ...REQUEST_IMAGE_BUDGETS,
    piProvider: provider,
  }
  const getModel = id => getModels().find(model => model.id === id)
  let profiles = new Map([[RACCOON_PROVIDER, profile]])
  const adapter = new RaccoonAdapter({
    profiles: () => profiles,
    resolveApiKey: async () => resolveToken(),
    auth: INERT_AUTH,
    resolveAttachments: options.resolveAttachments,
  }, getModel)

  return {
    adapter,
    invalidate() {
      // PiAiAdapter memoizes by this Map's identity. Replacing it rebuilds the
      // provider snapshot without sharing a mutable collection with in-flight calls.
      profiles = new Map([[RACCOON_PROVIDER, profile]])
    },
  }
}

/** Plugin entry: register the `raccoon` provider route and keep its catalog fresh. */
export function apply(ctx) {
  let models = FALLBACK_MODELS
  let stopped = false
  let inFlight
  const { adapter, invalidate } = createRaccoonAdapter({
    getModels: () => models,
    resolveAttachments: () => ctx.get('attachments'),
  })

  ctx.llm.registerAdapter([RACCOON_PROVIDER], adapter)

  const refresh = () => {
    if (stopped) return Promise.resolve(undefined)
    if (inFlight !== undefined) return inFlight
    inFlight = (async () => {
      try {
        const token = readRaccoonAccessToken()
        const next = await fetchRaccoonCatalog(token)
        if (stopped) return undefined
        models = next
        invalidate()
        ctx.logger.info(`dsh-connect-raccoon: loaded ${next.length} models from the live catalog`)
        return next
      } catch (error) {
        if (!stopped) {
          const message = error instanceof Error ? error.message : String(error)
          ctx.logger.warn(`dsh-connect-raccoon: catalog refresh failed; using the last-known roster: ${message}`)
        }
        return undefined
      } finally {
        inFlight = undefined
      }
    })()
    return inFlight
  }

  const timer = setInterval(() => { void refresh() }, RACCOON_REFRESH_INTERVAL_MS)
  timer.unref?.()
  ctx.effect(() => () => {
    stopped = true
    clearInterval(timer)
  })
  void refresh()

  return { refresh }
}

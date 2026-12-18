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

import { createProvider } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { LlmError, resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import z from '@deepseek-ai/schemastery'

import { defaultThinkingEffortOf, modelBadgeOf } from './lib/catalog.js'
import { FALLBACK_MODELS } from './lib/fallback-models.js'
import { RACCOON_AUTH_FILE_ENV, readRaccoonCredentials, resolveRaccoonAuthFile } from './lib/auth.js'
import { fetchRaccoonCatalog } from './lib/gateway.js'
import { RACCOON_PROVIDER, RACCOON_PROVIDER_NAME, toPiModel } from './lib/model.js'
import { DEFAULT_REFRESH_INTERVAL_HOURS, nextRefreshDelayMs, refreshIntervalMs } from './lib/refresh.js'
import { createAccountRestrictionGuard } from './lib/restrictions.js'
import { createRaccoonApi } from './lib/transport.js'

export const name = 'dsh-connect-raccoon'
export const inject = ['llm']

export { RACCOON_AUTH_FILE_ENV, RACCOON_PROVIDER, RACCOON_PROVIDER_NAME }
export { readRaccoonCredentials, resolveRaccoonAuthFile } from './lib/auth.js'
export { fetchRaccoonCatalog } from './lib/gateway.js'
export { toPiModel } from './lib/model.js'
export { RESTRICTION_COOLDOWN_MS, isAccountRestrictionText } from './lib/restrictions.js'
export { adaptRaccoonPayload } from './lib/transport.js'

/** Plugin settings, editable in the profile's `cordis.patch.yml` or the plugin's settings form. */
export const Config = z.object({
  enabled: z.boolean().default(true)
    .description('是否注册「商汤小浣熊」供应商；关闭后 DSH 不再提供这个模型来源。'),
  authFile: z.string().default('')
    .description('商汤小浣熊登录凭据文件路径。留空时先读环境变量 DSH_CONNECT_RACCOON_AUTH_FILE，再默认读取 %USERPROFILE%\\.office-raccoon\\agent\\config\\auth.json。'),
  refreshIntervalHours: z.number().step(1).min(1).max(168).default(DEFAULT_REFRESH_INTERVAL_HOURS)
    .description('模型目录的自动刷新间隔（小时）。'),
}).default({}).description('DSH Connect 商汤小浣熊 设置。')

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
 * Build the provider + adapter pair. The adapter is exercised through the
 * Harness runtime; the pure pieces it relies on live under `lib/` and are
 * unit-tested on their own.
 */
export function createRaccoonAdapter(options) {
  const getModels = options.getModels
  const resolveCredentials = options.resolveCredentials
  const restrictionGuard = options.restrictionGuard ?? createAccountRestrictionGuard()
  const defaultPolicy = resolveRetryPolicy(undefined, 'dsh-connect-raccoon default retryPolicy')
  // HTTP 429 from this vendor can mean the account-level 200109 restriction,
  // and retrying it is counted as another abnormal call. Never auto-retry a
  // rate-limit answer; retry only transient transport/server failures, twice.
  const retryPolicy = resolveRetryPolicy({
    mode: 'normal',
    maxRetries: 2,
    retryableCodes: defaultPolicy.retryableCodes.filter(code => code !== 'RATE_LIMIT'),
    backoff: { initialDelayMs: 1000, maxDelayMs: 8000, jitterRatio: 0.2 },
  }, 'dsh-connect-raccoon retryPolicy')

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
    api: createRaccoonApi(openAICompletionsApi(), {
      guard: restrictionGuard,
      createBlockedError: message => new LlmError(message, 'RATE_LIMIT'),
    }),
  })
  // getModels is read live, so a catalog refresh is visible on the next call.
  const provider = { ...baseProvider, getModels: () => buildModels() }
  const profile = {
    provider: RACCOON_PROVIDER,
    displayName: RACCOON_PROVIDER_NAME,
    streamIdleTimeoutMs: 300_000,
    retryPolicy,
    configuredMaxTokens: new Map(),
    modelErrors: new Map(),
    ...REQUEST_IMAGE_BUDGETS,
    piProvider: provider,
  }
  const getModel = id => getModels().find(model => model.id === id)
  let profiles = new Map([[RACCOON_PROVIDER, profile]])
  const adapter = new RaccoonAdapter({
    profiles: () => profiles,
    // Re-read per request, so a login or account switch in the desktop app
    // takes effect on the next call without reloading the plugin.
    resolveApiKey: async () => resolveCredentials().accessToken,
    prepareHeaders: (_request, headers) => {
      const { orgCode } = resolveCredentials()
      if (orgCode !== undefined) headers.set('X-Org-Code', orgCode)
      return headers
    },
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
export function apply(ctx, config) {
  const settings = config ?? {}
  if (settings.enabled === false) {
    ctx.logger.info('dsh-connect-raccoon: disabled by configuration; the raccoon provider is not registered')
    return
  }
  const authFile = resolveRaccoonAuthFile({ authFile: settings.authFile })
  const intervalMs = refreshIntervalMs(settings.refreshIntervalHours)
  const readCredentials = () => readRaccoonCredentials(authFile)

  // The bundled roster is a capability fallback only. Its prices and promotions
  // may be out of date, so stale entries show no multiplier and no badge until a
  // live read replaces them.
  let models = FALLBACK_MODELS.map(model => ({ ...model, stale: true }))
  let fingerprint = JSON.stringify(models)
  let stopped = false
  let inFlight
  let timer
  let failures = 0

  const { adapter, invalidate } = createRaccoonAdapter({
    getModels: () => models,
    resolveCredentials: readCredentials,
    resolveAttachments: () => ctx.get('attachments'),
  })

  ctx.llm.registerAdapter([RACCOON_PROVIDER], adapter)

  /** Read the live catalog once; resolves to whether it was read successfully. */
  const refresh = () => {
    if (stopped) return Promise.resolve(false)
    if (inFlight !== undefined) return inFlight
    inFlight = (async () => {
      try {
        const next = await fetchRaccoonCatalog(readCredentials())
        if (stopped) return false
        const nextFingerprint = JSON.stringify(next)
        if (nextFingerprint !== fingerprint) {
          models = next
          fingerprint = nextFingerprint
          invalidate()
          try {
            // Lets the model picker reload without a page refresh.
            ctx.emit('llm/models-updated', RACCOON_PROVIDER)
          } catch (error) {
            ctx.logger.warn(`dsh-connect-raccoon: model-update notification failed: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
        ctx.logger.info(`dsh-connect-raccoon: loaded ${next.length} models from the live catalog`)
        return true
      } catch (error) {
        if (!stopped) {
          const message = error instanceof Error ? error.message : String(error)
          ctx.logger.warn(`dsh-connect-raccoon: catalog refresh failed; keeping the last-known roster: ${message}`)
        }
        return false
      } finally {
        inFlight = undefined
      }
    })()
    return inFlight
  }

  const schedule = () => {
    timer = setTimeout(() => { void run() }, nextRefreshDelayMs(intervalMs, failures))
    timer.unref?.()
  }
  const run = async () => {
    const ok = await refresh()
    if (stopped) return
    failures = ok ? 0 : failures + 1
    schedule()
  }

  ctx.effect(() => () => {
    stopped = true
    if (timer !== undefined) clearTimeout(timer)
  })
  void run()

  return { refresh }
}

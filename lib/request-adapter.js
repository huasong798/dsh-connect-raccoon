/**
 * DSH Connect Raccoon — in-process request framework.
 *
 * This is our own direct pi-ai adapter: no loopback OpenAI shim and no extra
 * local listening port. It dispatches through the Harness LLM seam to the
 * Raccoon gateway, translates thinking levels to the private wire field,
 * refuses to auto-retry account restrictions, and reads credentials per call.
 */

import { createProvider } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { LlmError, resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'

import {
  RACCOON_PROVIDER,
  RACCOON_PROVIDER_NAME,
  catalogBadge,
  defaultCatalogThinkingEffort,
  toPiCatalogModel,
} from './model.js'
import { createAccountRestrictionGuard } from './restrictions.js'
import { createRaccoonApi } from './transport.js'

export { RACCOON_PROVIDER, RACCOON_PROVIDER_NAME }

/** Inert pi-ai credential plane: our adapter supplies the bearer token per call. */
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

/** PiAiAdapter subclass adding catalog badges and per-model default thinking tiers. */
class RaccoonAdapter extends PiAiAdapter {
  constructor(config, getModel) {
    super(config)
    this.getModel = getModel
  }

  async listModels(provider) {
    const models = await super.listModels(provider)
    return models.map(model => {
      const badge = catalogBadge(this.getModel(model.id))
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
    const effort = defaultCatalogThinkingEffort(this.getModel(info.id))
    if (effort === undefined || info.reasoning === undefined) return info
    if (!info.reasoning.efforts.some(item => item.id === effort)) return info
    if (info.reasoning.defaultEffort === effort) return info
    return { ...info, reasoning: { ...info.reasoning, defaultEffort: effort } }
  }
}

/**
 * Build the provider + adapter pair. `getModels` returns enabled account-catalog
 * entries; `resolveCredentials` returns `{ accessToken, orgCode? }` or throws a
 * user-readable login error. `restrictionGuard` may be shared with the account
 * client so chat and background account calls rest together after 200109.
 */
export function createRaccoonAdapter(options) {
  const getModels = options.getModels
  const resolveCredentials = options.resolveCredentials
  const restrictionGuard = options.restrictionGuard ?? createAccountRestrictionGuard()
  const defaultPolicy = resolveRetryPolicy(undefined, 'dsh-connect-raccoon default retryPolicy')
  // 429 from this vendor can be the account-level 200109 restriction; retrying
  // it counts as another abnormal call. Retry only transient transport/server
  // failures, twice, and never RATE_LIMIT.
  const retryPolicy = resolveRetryPolicy({
    mode: 'normal',
    maxRetries: 2,
    retryableCodes: defaultPolicy.retryableCodes.filter(code => code !== 'RATE_LIMIT'),
    backoff: { initialDelayMs: 1000, maxDelayMs: 8000, jitterRatio: 0.2 },
  }, 'dsh-connect-raccoon retryPolicy')

  const buildModels = () => getModels().map(toPiCatalogModel)
  const baseProvider = createProvider({
    id: RACCOON_PROVIDER,
    name: RACCOON_PROVIDER_NAME,
    auth: {
      apiKey: {
        name: '商汤小浣熊访问令牌',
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
  // getModels is read live, so catalog/toggle changes reach the next call.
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
  let currentOrgCode
  const adapter = new RaccoonAdapter({
    profiles: () => profiles,
    // Re-read on every call so a QR login, vault refresh, or desktop re-login
    // reaches the next request without reloading the plugin.
    resolveApiKey: async () => {
      const credential = await resolveCredentials()
      currentOrgCode = credential?.orgCode
      return credential?.accessToken
    },
    prepareHeaders: (_request, headers) => {
      if (currentOrgCode !== undefined) headers.set('X-Org-Code', currentOrgCode)
      return headers
    },
    auth: INERT_AUTH,
    resolveAttachments: options.resolveAttachments,
  }, getModel)

  return {
    adapter,
    invalidate() {
      // PiAiAdapter memoizes by this Map's identity. Replacing it rebuilds the
      // snapshot without sharing a mutable collection with in-flight calls.
      profiles = new Map([[RACCOON_PROVIDER, profile]])
    },
  }
}

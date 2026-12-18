/**
 * Convert one normalized Raccoon catalog entry into the model descriptor the
 * Harness pi-ai adapter dispatches. Pure, so the wire-relevant fields are
 * unit-tested without the Harness runtime.
 */

import {
  defaultThinkingEffortOf,
  modelBadgeOf,
  modelDisplayName,
  modelInputModalities,
  thinkingLevelMapOf,
} from './catalog.js'
import { RACCOON_API_BASE } from './gateway.js'

export const RACCOON_PROVIDER = 'raccoon'
export const RACCOON_PROVIDER_NAME = '商汤小浣熊'

/** No per-token pricing is knowable for a credit multiplier; report zero. */
const NO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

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

/** Convert an account catalog entry's thinking metadata to the pure shape. */
function normalizedThinking(info) {
  const raw = info?.thinking
  if (!raw || raw.supported !== true) return null
  return {
    supported: true,
    canDisable: raw.canDisable === true,
    defaultLevel: typeof raw.defaultLevel === 'string' ? raw.defaultLevel : '',
    displayLevels: Array.isArray(raw.levels) ? raw.levels : [],
  }
}

/**
 * Convert an entry held by the account catalog (`lib/catalog-store.js`) into
 * the model descriptor consumed by pi-ai. The catalog name already carries its
 * promotion/rate suffix, so it is used verbatim.
 */
export function toPiCatalogModel(info) {
  const thinkingLevelMap = thinkingLevelMapOf(normalizedThinking(info))
  return {
    id: info.id,
    name: info.name,
    api: 'openai-completions',
    provider: RACCOON_PROVIDER,
    baseUrl: RACCOON_API_BASE,
    input: info.vision === true ? ['text', 'image'] : ['text'],
    cost: NO_COST,
    contextWindow: info.contextWindow ?? 128_000,
    maxTokens: info.maxTokens ?? 8_192,
    reasoning: thinkingLevelMap !== undefined,
    ...thinkingLevelMap === undefined ? {} : { thinkingLevelMap },
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsReasoningEffort: thinkingLevelMap !== undefined,
      supportsUsageInStreaming: true,
      maxTokensField: 'max_tokens',
    },
  }
}

/** The catalog entry's default thinking effort, expressed as a DSH effort id. */
export function defaultCatalogThinkingEffort(info) {
  return defaultThinkingEffortOf(normalizedThinking(info))
}

/** Promotion badge for an account catalog entry carrying billing metadata. */
export function catalogBadge(info) {
  if (info?.billingStatus === undefined) return undefined
  return modelBadgeOf({ billing: { status: info.billingStatus, note: info.billingNote ?? '' } })
}

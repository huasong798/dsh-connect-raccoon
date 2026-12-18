/**
 * Convert one normalized Raccoon catalog entry into the model descriptor the
 * Harness pi-ai adapter dispatches. Pure, so the wire-relevant fields are
 * unit-tested without the Harness runtime.
 */

import { modelDisplayName, modelInputModalities, thinkingLevelMapOf } from './catalog.js'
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

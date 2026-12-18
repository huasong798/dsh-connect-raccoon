import assert from 'node:assert/strict'
import test from 'node:test'

import { normalizeCatalogEntry } from '../lib/catalog.js'
import { RACCOON_API_BASE } from '../lib/gateway.js'
import {
  RACCOON_PROVIDER,
  catalogBadge,
  defaultCatalogThinkingEffort,
  toPiCatalogModel,
  toPiModel,
} from '../lib/model.js'
import { fallbackModels } from '../lib/upstream.js'

const visionThinking = normalizeCatalogEntry({
  api_protocol: 'chat',
  name: 'sn-vision',
  description: 'Vision-Model',
  visible: true,
  tags: ['general', 'vision'],
  billing_multiplier: 1,
  billing_effective_multiplier: 0.75,
  billing_status: 'discount',
  params: {
    context_window: 1_000_000,
    max_tokens: 100_000,
    raccoon_thinking: {
      supported: true,
      can_disable: true,
      default_level: 'off',
      display_levels: [{ value: 'level_1', label: 'Minimal' }, { value: 'level_5', label: 'Max' }],
    },
  },
}, 'sn-vision')

const textPlain = normalizeCatalogEntry({
  api_protocol: 'chat',
  name: 'sn-text',
  description: 'Text-Model',
  visible: true,
  tags: ['general'],
  params: { context_window: 262_144, max_tokens: 65_536 },
}, 'sn-text')

test('describes a vision model with thinking tiers for the OpenAI-compatible gateway', () => {
  const descriptor = toPiModel(visionThinking)
  assert.equal(descriptor.id, 'sn-vision')
  assert.equal(descriptor.name, 'Vision-Model · x0.75')
  assert.equal(descriptor.api, 'openai-completions')
  assert.equal(descriptor.provider, RACCOON_PROVIDER)
  assert.equal(descriptor.baseUrl, RACCOON_API_BASE)
  assert.deepEqual(descriptor.input, ['text', 'image'])
  assert.deepEqual(descriptor.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
  assert.equal(descriptor.contextWindow, 1_000_000)
  assert.equal(descriptor.maxTokens, 100_000)
  assert.equal(descriptor.reasoning, true)
  assert.equal(descriptor.thinkingLevelMap.off, 'off')
  assert.equal(descriptor.thinkingLevelMap.minimal, 'level_1')
  assert.equal(descriptor.thinkingLevelMap.max, 'level_5')
  assert.equal(descriptor.thinkingLevelMap.medium, null)
  assert.deepEqual(descriptor.compat, {
    supportsStore: false,
    supportsDeveloperRole: false,
    supportsReasoningEffort: true,
    supportsUsageInStreaming: true,
    maxTokensField: 'max_tokens',
  })
})

test('describes a text-only model without reasoning metadata', () => {
  const descriptor = toPiModel(textPlain)
  assert.deepEqual(descriptor.input, ['text'])
  assert.equal(descriptor.reasoning, false)
  assert.ok(!('thinkingLevelMap' in descriptor))
  assert.equal(descriptor.compat.supportsReasoningEffort, false)
  assert.equal(descriptor.contextWindow, 262_144)
  assert.equal(descriptor.maxTokens, 65_536)
})

test('a stale fallback entry shows its bare name and no price', () => {
  const descriptor = toPiModel({ ...visionThinking, stale: true })
  assert.equal(descriptor.name, 'Vision-Model')
  assert.equal(descriptor.reasoning, true)
})

test('the settings-card account catalog converts to the same direct request descriptors', () => {
  const fallback = fallbackModels()
  assert.equal(fallback.length, 10, 'offline roster tracks our latest known catalog')
  const free = fallback.find(model => model.id === 'sn-sensenova-6-9-flash')
  assert.equal(free.name, 'SenseNova-6.9-Flash · 免费')
  assert.equal(free.free, true)
  assert.equal(free.vision, true)
  const descriptor = toPiCatalogModel(free)
  assert.equal(descriptor.id, 'sn-sensenova-6-9-flash')
  assert.equal(descriptor.name, 'SenseNova-6.9-Flash · 免费')
  assert.equal(descriptor.baseUrl, RACCOON_API_BASE)
  assert.deepEqual(descriptor.input, ['text', 'image'])
  assert.equal(descriptor.thinkingLevelMap.off, 'off')
  assert.equal(descriptor.thinkingLevelMap.low, 'level_1')
  assert.equal(descriptor.thinkingLevelMap.high, 'level_3')
  assert.equal(descriptor.thinkingLevelMap.max, 'level_5')
  assert.equal(defaultCatalogThinkingEffort(free), 'off')
  assert.deepEqual(catalogBadge(free), {
    text: { en: 'Limited-time free', zh: '限免至12.21' },
    tone: 'success',
  })

  const charged = fallback.find(model => model.id === 'sn-deepseek-v4-1-flash-1214')
  assert.equal(charged.name, 'DeepSeek-V4.1-Flash-1214 · x0.5→x0.45')
  assert.equal(charged.rate, 0.45)
  assert.equal(charged.rateBase, 0.5)
  const chargedDescriptor = toPiCatalogModel(charged)
  assert.equal(chargedDescriptor.reasoning, true)
  assert.equal(chargedDescriptor.thinkingLevelMap.off, 'off')
  assert.equal(defaultCatalogThinkingEffort(charged), 'off')
  assert.deepEqual(catalogBadge(charged), {
    text: { en: 'Limited-time discount', zh: '限时优惠' },
    tone: 'info',
  })
})

test('an enabled-catalog hidden router is not offered while the all-ready list carries ten entries', () => {
  const ids = fallbackModels().map(model => model.id)
  assert.ok(ids.includes('raccoon-090dd3'))
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(!ids.includes('raccoon-19b265'))
})

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  defaultThinkingEffortOf,
  modelBadgeOf,
  modelDisplayName,
  modelInputModalities,
  normalizeModelCatalog,
  thinkingLevelMapOf,
} from '../lib/catalog.js'

const samplePayload = {
  data: {
    categories: [
      {
        type: 'chat',
        default_model: 'raccoon-default',
        models: [
          {
            api_protocol: 'chat',
            name: 'raccoon-default',
            description: 'Raccoon-Work',
            display_description: '复杂办公任务',
            visible: false,
            tags: ['general', 'vision', 'vision'],
            billing_multiplier: 1,
            billing_effective_multiplier: 1,
            billing_status: 'normal',
            params: {
              context_window: 1000000,
              max_tokens: 100000,
              raccoon_thinking: {
                supported: true,
                can_disable: false,
                default_level: 'level_1',
                display_levels: [
                  { value: 'level_1', label: 'Minimal' },
                  { value: 'level_3', label: 'Medium' },
                  { value: 'level_5', label: 'Max' },
                ],
              },
            },
          },
          {
            api_protocol: 'chat',
            name: 'raccoon-hidden-router',
            description: 'Hidden dated variant',
            visible: false,
            tags: ['code'],
          },
          {
            api_protocol: 'chat',
            name: 'sn-free-vision',
            description: 'GLM-5.3-Flash',
            display_description: '轻量任务',
            visible: true,
            tags: ['fast', 'VISION'],
            billing_multiplier: 0.2,
            billing_effective_multiplier: 0,
            billing_status: 'limited_free',
            billing_status_note: '限免至12.21',
            params: {
              context_window: '262144',
              max_tokens: 65536,
              raccoon_thinking: {
                supported: true,
                can_disable: true,
                default_level: 'off',
                display_levels: [
                  { value: 'level_1', label: 'Low' },
                  { value: 'level_3', label: 'High' },
                ],
              },
            },
          },
          {
            api_protocol: 'chat',
            name: 'sn-discount-text',
            description: 'Qwen4-Max',
            visible: true,
            tags: ['reasoning'],
            billing_multiplier: 1,
            billing_effective_multiplier: 0.75,
            billing_status: 'discount',
            billing_status_note: '限时折扣',
          },
          {
            api_protocol: 'embedding',
            name: 'not-chat',
            visible: true,
          },
        ],
      },
      {
        type: 'image',
        default_model: 'image-only',
        models: [{ api_protocol: 'chat', name: 'image-only', visible: true }],
      },
    ],
  },
}

test('normalizes chat models, keeps the hidden catalog default, and drops hidden dated variants', () => {
  const models = normalizeModelCatalog(samplePayload)
  assert.deepEqual(models.map(model => model.id), ['raccoon-default', 'sn-free-vision', 'sn-discount-text'])

  const first = models[0]
  assert.equal(first.name, 'Raccoon-Work')
  assert.equal(first.description, '复杂办公任务')
  assert.deepEqual(first.tags, ['general', 'vision'])
  assert.equal(first.contextWindow, 1_000_000)
  assert.equal(first.maxTokens, 100_000)
  assert.equal(first.thinking.canDisable, false)
  assert.equal(first.thinking.defaultLevel, 'level_1')

  const free = models[1]
  assert.equal(free.contextWindow, 262_144)
  assert.equal(free.maxTokens, 65_536)
  assert.deepEqual(free.billing, { multiplier: 0.2, effective: 0, status: 'limited_free', note: '限免至12.21' })
  assert.deepEqual(modelInputModalities(free), ['text', 'image'])
})

test('maps Raccoon labels to pi-ai thinking levels without inventing unsupported ones', () => {
  const models = normalizeModelCatalog(samplePayload)
  assert.deepEqual(thinkingLevelMapOf(models[0].thinking), {
    off: null,
    minimal: 'level_1',
    low: null,
    medium: 'level_3',
    high: null,
    xhigh: null,
    max: 'level_5',
  })
  assert.deepEqual(thinkingLevelMapOf(models[1].thinking), {
    off: 'off',
    minimal: null,
    low: 'level_1',
    medium: null,
    high: 'level_3',
    xhigh: null,
    max: null,
  })
  assert.equal(thinkingLevelMapOf(models[2].thinking), undefined)
})

test('resolves the catalog default thinking tier and defaults that disable thinking to off', () => {
  const models = normalizeModelCatalog(samplePayload)
  assert.equal(defaultThinkingEffortOf(models[0].thinking), 'minimal')
  assert.equal(defaultThinkingEffortOf(models[1].thinking), 'off')
  assert.equal(defaultThinkingEffortOf(models[2].thinking), undefined)
})

test('displays the effective credit multiplier, including zero for limited-free models', () => {
  const models = normalizeModelCatalog(samplePayload)
  assert.equal(modelDisplayName(models[0]), 'Raccoon-Work · x1.00')
  assert.equal(modelDisplayName(models[1]), 'GLM-5.3-Flash · x0.00')
  assert.equal(modelDisplayName(models[2]), 'Qwen4-Max · x0.75')
})

test('maps billing promotions to localized DSH badges', () => {
  const models = normalizeModelCatalog(samplePayload)
  assert.equal(modelBadgeOf(models[0]), undefined)
  assert.deepEqual(modelBadgeOf(models[1]), {
    text: { en: 'Limited-time free', zh: '限免至12.21' },
    tone: 'success',
  })
  assert.deepEqual(modelBadgeOf(models[2]), {
    text: { en: 'Limited-time discount', zh: '限时折扣' },
    tone: 'info',
  })
})

test('returns no models for malformed catalog payloads', () => {
  assert.deepEqual(normalizeModelCatalog(null), [])
  assert.deepEqual(normalizeModelCatalog({}), [])
  assert.deepEqual(normalizeModelCatalog({ data: { categories: [{ type: 'chat', models: [] }] } }), [])
})

test('a stale fallback entry hides remembered prices and time-bound promotions', () => {
  const [limitedFree, discounted] = normalizeModelCatalog(samplePayload).slice(1)
  const staleFree = { ...limitedFree, stale: true }
  const staleDiscount = { ...discounted, stale: true }
  assert.equal(modelDisplayName(staleFree), 'GLM-5.3-Flash')
  assert.equal(modelDisplayName(staleDiscount), 'Qwen4-Max')
  assert.equal(modelBadgeOf(staleFree), undefined)
  assert.equal(modelBadgeOf(staleDiscount), undefined)
  // Capabilities are not time-bound and stay available from the fallback.
  assert.deepEqual(modelInputModalities(staleFree), ['text', 'image'])
  assert.equal(defaultThinkingEffortOf(staleFree.thinking), 'off')
})

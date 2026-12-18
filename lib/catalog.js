/**
 * Pure catalog/mapping helpers for dsh-connect-raccoon.
 *
 * This module deliberately has no Harness or Electron imports so the mapping
 * rules can be exercised by plain Node. Only the host entry imports DSH.
 */

const THINKING_IDS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']

const LABEL_TO_THINKING = new Map([
  ['minimal', 'minimal'],
  ['low', 'low'],
  ['medium', 'medium'],
  ['high', 'high'],
  ['xhigh', 'xhigh'],
  ['extra high', 'xhigh'],
  ['max', 'max'],
  ['maximum', 'max'],
])

/** Return a positive finite number, or undefined. */
function positiveNumber(value) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** Return any finite number (zero is valid for a free multiplier), or undefined. */
function finiteNumber(value) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(n) ? n : undefined
}

/**
 * Normalize the subset of a Raccoon model-catalog entry that DSH needs.
 * Hidden router-only variants are dropped; the catalog's chat default is kept
 * even when marked hidden because the desktop app itself offers it.
 */
export function normalizeCatalogEntry(raw, categoryDefaultId, overrides = {}) {
  if (!raw || typeof raw !== 'object') return undefined
  if (raw.api_protocol !== undefined && raw.api_protocol !== 'chat') return undefined
  const id = typeof raw.name === 'string' ? raw.name.trim()
    : typeof raw.model_name === 'string' ? raw.model_name.trim() : ''
  if (!id) return undefined
  if (raw.visible === false && id !== categoryDefaultId) return undefined

  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.filter(tag => typeof tag === 'string' && tag.trim() !== '').map(tag => tag.trim().toLowerCase()))]
    : []
  const params = raw.params && typeof raw.params === 'object' ? raw.params : {}
  const rawThinking = params.raccoon_thinking
  let thinking = null
  if (rawThinking && typeof rawThinking === 'object' && rawThinking.supported !== false) {
    const displayLevels = Array.isArray(rawThinking.display_levels)
      ? rawThinking.display_levels.flatMap(level => {
          if (!level || typeof level !== 'object' || typeof level.label !== 'string') return []
          const idFromLabel = LABEL_TO_THINKING.get(level.label.trim().toLowerCase())
          return idFromLabel === undefined ? [] : [{ value: typeof level.value === 'string' ? level.value : '', label: level.label.trim() }]
        })
      : []
    if (displayLevels.length > 0) {
      thinking = {
        supported: true,
        canDisable: rawThinking.can_disable === true,
        defaultLevel: typeof rawThinking.default_level === 'string' ? rawThinking.default_level : '',
        displayLevels,
      }
    }
  }

  const multiplier = finiteNumber(raw.billing_multiplier)
  const effective = finiteNumber(raw.billing_effective_multiplier) ?? multiplier
  const knownStatus = ['normal', 'discount', 'limited_free'].includes(raw.billing_status) ? raw.billing_status : undefined
  const billing = {
    ...(multiplier === undefined ? {} : { multiplier }),
    ...(effective === undefined ? {} : { effective }),
    ...(knownStatus === undefined ? {} : { status: knownStatus }),
    note: typeof raw.billing_status_note === 'string' ? raw.billing_status_note.trim() : '',
  }

  const name = typeof raw.description === 'string' && raw.description.trim() !== ''
    ? raw.description.trim()
    : typeof raw.model_name === 'string' && raw.model_name.trim() !== '' ? raw.model_name.trim() : id
  const description = typeof raw.display_description === 'string' && raw.display_description.trim() !== ''
    ? raw.display_description.trim()
    : typeof raw.description === 'string' ? raw.description.trim() : undefined

  return {
    id,
    name,
    ...(description === undefined || description === name ? {} : { description }),
    tags,
    contextWindow: positiveNumber(params.context_window) ?? positiveNumber(raw.context_window) ?? positiveNumber(raw.contextWindow) ?? 128_000,
    maxTokens: positiveNumber(params.max_tokens) ?? positiveNumber(raw.max_tokens) ?? positiveNumber(raw.maxTokens) ?? 16_384,
    thinking,
    billing,
    ...overrides,
  }
}

/** Normalize a complete `/model_catalog` response. */
export function normalizeModelCatalog(payload) {
  const categories = Array.isArray(payload?.data?.categories)
    ? payload.data.categories
    : Array.isArray(payload?.categories) ? payload.categories : []
  const seen = new Set()
  const models = []
  for (const category of categories) {
    if (!category || typeof category !== 'object') continue
    if (category.type !== undefined && category.type !== 'chat') continue
    const defaultId = typeof category.default_model === 'string'
      ? category.default_model
      : typeof category.default_models?.chat === 'string' ? category.default_models.chat : undefined
    if (!Array.isArray(category.models)) continue
    for (const raw of category.models) {
      const model = normalizeCatalogEntry(raw, defaultId)
      if (model === undefined || seen.has(model.id)) continue
      seen.add(model.id)
      models.push(model)
    }
  }
  return models
}

/**
 * Human-facing model name includes the effective credit multiplier when known.
 * A stale entry (the bundled fallback, before the first live read) carries no
 * multiplier, because a remembered price must not be shown as current.
 */
export function modelDisplayName(model) {
  const base = model.name || model.id
  if (model.stale === true) return base
  return typeof model.billing?.effective === 'number'
    ? `${base} · x${model.billing.effective.toFixed(2)}`
    : base
}

/** Whether this model accepts image input, as advertised by the catalog. */
export function modelInputModalities(model) {
  return model.tags.includes('vision') ? ['text', 'image'] : ['text']
}

/**
 * Translate the Raccoon catalog's display levels into pi-ai's thinking map.
 * Raccoon's labels map to the standard OpenAI-style reasoning_effort values.
 */
export function thinkingLevelMapOf(thinking) {
  if (!thinking?.supported || !Array.isArray(thinking.displayLevels) || thinking.displayLevels.length === 0) return undefined
  const map = {
    off: thinking.canDisable === true ? 'off' : null,
    minimal: null,
    low: null,
    medium: null,
    high: null,
    xhigh: null,
    max: null,
  }
  let hasLevel = false
  for (const level of thinking.displayLevels) {
    const id = LABEL_TO_THINKING.get(String(level?.label ?? '').trim().toLowerCase())
    if (id !== undefined) {
      // pi-ai carries the mapped string to the wire as `reasoning_effort`; the
      // transport wrapper then renames it to `raccoon_thinking_level`. Prefer
      // the catalog's own level value (level_1 … level_5) so labels that skip
      // a slot keep the vendor's numbering.
      const value = typeof level.value === 'string' ? level.value.trim().toLowerCase() : ''
      map[id] = /^level_[1-5]$/.test(value) ? value : id
      hasLevel = true
    }
  }
  return hasLevel ? map : undefined
}

/** The catalog's default thinking level, expressed as a DSH effort id. */
export function defaultThinkingEffortOf(thinking) {
  if (!thinking?.supported) return undefined
  const map = thinkingLevelMapOf(thinking)
  if (map === undefined) return undefined
  const raw = String(thinking.defaultLevel ?? '').trim().toLowerCase()
  if (raw === 'off' || raw === 'none' || raw === 'disabled') {
    return map.off === 'off' ? 'off' : undefined
  }
  const level = thinking.displayLevels.find(item => String(item.value).toLowerCase() === raw)
  const id = LABEL_TO_THINKING.get(String(level?.label ?? '').toLowerCase())
  return id !== undefined && typeof map[id] === 'string' ? id : undefined
}

/**
 * Optional DSH model-picker badge for limited-free / discounted models.
 * Stale entries get none: promotions are time-bound and expire silently.
 */
export function modelBadgeOf(model) {
  if (model.stale === true) return undefined
  const billing = model.billing
  if (!billing || billing.status === 'normal') return undefined
  const note = typeof billing.note === 'string' && billing.note.trim() !== '' ? billing.note.trim() : undefined
  if (billing.status === 'limited_free') {
    return { text: { en: 'Limited-time free', zh: note ?? '限免' }, tone: 'success' }
  }
  if (billing.status === 'discount') {
    return { text: { en: 'Limited-time discount', zh: note ?? '限时折扣' }, tone: 'info' }
  }
  return undefined
}

export { THINKING_IDS }

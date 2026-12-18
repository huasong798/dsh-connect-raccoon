/**
 * Thin wrapper around pi-ai's OpenAI-completions transport for Raccoon:
 *
 * - translates pi-ai's OpenAI-style `reasoning_effort` into the vendor's
 *   private `raccoon_thinking_level` field on the wire;
 * - observes terminal error events so an account-level 200109 restriction
 *   switches the route to a local rest with no further upstream requests;
 * - keeps every underlying stream's API (async iterator, `.result()`) intact.
 */

import { isAccountRestrictionText } from './restrictions.js'

/** Convert the private thinking effort pi-ai produced into Raccoon's wire field. */
export function adaptRaccoonPayload(params) {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) return params
  const next = { ...params }
  const requested = next.reasoning_effort
  delete next.reasoning_effort
  // pi-ai's "off" is not a Raccoon level: omitting the field lets a thinking-by-default
  // model keep its default and lets an off-by-default model stay off.
  if (typeof requested === 'string' && /^level_[1-5]$/.test(requested)) {
    next.raccoon_thinking_level = requested
  } else if (Object.hasOwn(next, 'raccoon_thinking_level')) {
    delete next.raccoon_thinking_level
  }
  return next
}

/** Pull the rendered upstream error message out of a pi-ai terminal event. */
function errorTextOf(event) {
  if (event?.type === 'error') return String(event.error?.errorMessage ?? event.error?.message ?? '')
  if (event?.type === 'done' && event.message?.stopReason === 'error') return String(event.message.errorMessage ?? event.message.message ?? '')
  return undefined
}

/**
 * Wrap the real OpenAI-completions API. `baseApi` is normally the value of
 * `openAICompletionsApi()`; tests pass a fake with the same stream shape.
 * @param baseApi - `{ stream, streamSimple }` provider streams.
 * @param guard - account restriction state from `createAccountRestrictionGuard`.
 * @param createBlockedError - builds the error thrown while the route rests.
 * @param now - clock, injectable for tests.
 */
export function createRaccoonApi(baseApi, options) {
  const { guard, createBlockedError, now = Date.now } = options

  const wrapOptions = optionsArg => {
    const outer = optionsArg?.onPayload
    return {
      ...optionsArg,
      async onPayload(params, model) {
        const adapted = adaptRaccoonPayload(params)
        if (typeof outer !== 'function') return adapted
        const overridden = await outer(adapted, model)
        return overridden === undefined ? adapted : overridden
      },
    }
  }

  const observeEvent = event => {
    const text = errorTextOf(event)
    if (text !== undefined && isAccountRestrictionText(text)) guard.observeError(text, now())
  }

  const observeEvents = events => new Proxy(events, {
    get(target, property) {
      if (property === Symbol.asyncIterator) {
        return async function* observed() {
          for await (const event of target) {
            observeEvent(event)
            yield event
          }
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  const guarded = (call, model, context, optionsArg) => {
    const blocked = guard.blockedMessage(now())
    if (blocked !== undefined) throw createBlockedError(blocked)
    return observeEvents(call(model, context, wrapOptions(optionsArg)))
  }

  return {
    ...baseApi,
    stream: (model, context, optionsArg) => guarded(baseApi.stream, model, context, optionsArg),
    streamSimple: (model, context, optionsArg) => guarded(baseApi.streamSimple, model, context, optionsArg),
  }
}

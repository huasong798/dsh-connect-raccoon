import assert from 'node:assert/strict'
import test from 'node:test'

import {
  RESTRICTION_COOLDOWN_MS,
  createAccountRestrictionGuard,
  isAccountRestrictionText,
} from '../lib/restrictions.js'
import { adaptRaccoonPayload, createRaccoonApi } from '../lib/transport.js'

/** A small async-iterable event stream with a `.result()` like pi-ai's. */
function eventStream(events) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const event of events) yield event
    },
    async result() {
      const last = events.at(-1)
      return last?.type === 'error' ? last.error : last?.message
    },
  }
}

const restrictedText = '429: {"code":200109,"message":"检测到异常调用或非官方客户端访问，账号已临时限制使用，限制将在几小时后自动解除，期间不支持提前恢复 [200109]","type":"rate_limit_error"}'

test('renames reasoning_effort to raccoon_thinking_level and never sends off', () => {
  const original = { model: 'sn-glm-5-3-flash', messages: [], reasoning_effort: 'level_3' }
  const adapted = adaptRaccoonPayload(original)
  assert.equal(adapted.reasoning_effort, undefined)
  assert.equal(adapted.raccoon_thinking_level, 'level_3')
  assert.equal(original.reasoning_effort, 'level_3', 'the input object is not mutated')
  assert.deepEqual(adaptRaccoonPayload({ model: 'x', reasoning_effort: 'off' }), { model: 'x' })
  assert.deepEqual(adaptRaccoonPayload({ model: 'x', reasoning_effort: 'level_2', raccoon_thinking_level: 'level_5' }), {
    model: 'x',
    raccoon_thinking_level: 'level_2',
  })
  assert.deepEqual(adaptRaccoonPayload({ model: 'x' }), { model: 'x' })
})

test('wraps both provider streams and hooks onPayload without dropping the caller hook', async () => {
  const seen = []
  const outerPayloads = []
  const baseApi = {
    stream(model, context, options) {
      seen.push({ method: 'stream', options })
      return eventStream([{ type: 'done', message: { stopReason: 'stop', text: 'ok' } }])
    },
    streamSimple(model, context, options) {
      seen.push({ method: 'streamSimple', options })
      return eventStream([{ type: 'done', message: { stopReason: 'stop', text: 'ok' } }])
    },
  }
  const guard = createAccountRestrictionGuard()
  const api = createRaccoonApi(baseApi, { guard, createBlockedError: message => new Error(message) })
  const callerHook = async (params, model) => {
    outerPayloads.push({ params, model })
    return undefined
  }
  const stream = api.streamSimple(
    { id: 'm' },
    {},
    { reasoningEffort: 'high', onPayload: callerHook },
  )
  assert.equal(typeof stream.result, 'function', 'stream methods stay available')
  const events = []
  for await (const event of stream) events.push(event)
  assert.equal(events.length, 1)
  assert.deepEqual(await stream.result(), { stopReason: 'stop', text: 'ok' }, 'result resolves against the original target')
  assert.equal(seen[0].method, 'streamSimple')
  assert.equal(seen[0].options.reasoningEffort, 'high')
  const adapted = await seen[0].options.onPayload({ reasoning_effort: 'level_5', model: 'm' }, { id: 'm' })
  assert.deepEqual(adapted, { raccoon_thinking_level: 'level_5', model: 'm' })
  assert.equal(outerPayloads.length, 1)

  const stream2 = api.stream({ id: 'm' }, {}, { onPayload: callerHook })
  for await (const _event of stream2) {}
  assert.equal(seen[1].method, 'stream')
})

test('surfaces the original error event and then makes zero further upstream calls', async () => {
  let calls = 0
  let clock = 1_700_000_000_000
  const baseApi = {
    stream() { throw new Error('not used') },
    streamSimple() {
      calls++
      return eventStream([
        { type: 'start' },
        { type: 'error', reason: 'error', error: { stopReason: 'error', errorMessage: restrictedText } },
      ])
    },
  }
  const guard = createAccountRestrictionGuard({ now: () => clock })
  const api = createRaccoonApi(baseApi, {
    guard,
    now: () => clock,
    createBlockedError: message => Object.assign(new Error(message), { code: 'RATE_LIMIT' }),
  })
  const events = []
  for await (const event of api.streamSimple({}, {}, {})) events.push(event)
  assert.equal(events.at(-1).type, 'error', 'the first genuine refusal is still delivered unchanged')
  assert.equal(guard.snapshot().active, true)
  assert.equal(guard.snapshot().restrictedUntil, clock + RESTRICTION_COOLDOWN_MS)

  assert.throws(() => api.streamSimple({}, {}, {}), error => {
    assert.equal(error.code, 'RATE_LIMIT')
    assert.match(error.message, /200109/)
    assert.match(error.message, /3 小时|分钟/)
    assert.match(error.message, /不要连续点击重试/)
    return true
  })
  assert.equal(calls, 1, 'the blocked attempt never reaches the upstream transport')

  clock += RESTRICTION_COOLDOWN_MS + 1
  assert.equal(guard.snapshot().active, false)
  for await (const _event of api.streamSimple({}, {}, {})) {}
  assert.equal(calls, 2, 'after the local rest expires, one request is allowed again')
})

test('an ordinary 429 or network error is not treated as the account restriction', async () => {
  const guard = createAccountRestrictionGuard()
  const baseApi = {
    stream() { throw new Error('not used') },
    streamSimple() {
      return eventStream([{ type: 'error', error: { errorMessage: '429: {"code":429003,"message":"too many requests"}' } }])
    },
  }
  const api = createRaccoonApi(baseApi, { guard, createBlockedError: message => new Error(message) })
  for await (const _event of api.streamSimple({}, {}, {})) {}
  assert.equal(guard.snapshot().active, false)
  assert.equal(isAccountRestrictionText('{"code":200109}'), true)
  assert.equal(isAccountRestrictionText('HTTP 429 too many requests 1200109'), false)
})

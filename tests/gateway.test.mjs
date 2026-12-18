import assert from 'node:assert/strict'
import test from 'node:test'

import {
  RACCOON_CATALOG_ENDPOINT,
  RaccoonGatewayError,
  fetchRaccoonCatalog,
  raccoonRequestHeaders,
} from '../lib/gateway.js'

const catalogPayload = {
  data: {
    categories: [{
      type: 'chat',
      default_model: 'model-a',
      models: [{
        api_protocol: 'chat',
        name: 'model-a',
        description: 'Model A',
        visible: true,
        tags: ['vision'],
        params: { context_window: 1000, max_tokens: 100 },
      }],
    }],
  },
}

function okResponse(payload = catalogPayload) {
  return { ok: true, status: 200, async json() { return payload } }
}

function errorResponse(status) {
  return { ok: false, status, async json() { throw new Error('must not be read') } }
}

async function codeOf(run) {
  try {
    await run()
    return undefined
  } catch (error) {
    assert.ok(error instanceof RaccoonGatewayError, `expected RaccoonGatewayError, got ${error}`)
    return error.code
  }
}

test('sends the bearer token, and X-Org-Code only for an organization account', () => {
  assert.deepEqual(raccoonRequestHeaders({ accessToken: 'tok', orgCode: undefined }), {
    Authorization: 'Bearer tok',
    Accept: 'application/json',
  })
  assert.deepEqual(raccoonRequestHeaders({ accessToken: 'tok', orgCode: 'acme' }, 'text/event-stream'), {
    Authorization: 'Bearer tok',
    Accept: 'text/event-stream',
    'X-Org-Code': 'acme',
  })
})

test('reads and normalizes the live catalog with the desktop client request shape', async () => {
  let seen
  const models = await fetchRaccoonCatalog(
    { accessToken: 'tok', orgCode: 'acme' },
    { fetchImpl: async (url, init) => { seen = { url, init }; return okResponse() } },
  )
  assert.deepEqual(models.map(model => model.id), ['model-a'])
  assert.equal(seen.url, RACCOON_CATALOG_ENDPOINT)
  assert.equal(seen.init.method, 'GET')
  assert.equal(seen.init.redirect, 'error')
  assert.equal(seen.init.headers.Authorization, 'Bearer tok')
  assert.equal(seen.init.headers['X-Org-Code'], 'acme')
  assert.ok(seen.init.signal instanceof AbortSignal)
})

test('maps every failure to a stable code and a message without credentials', async () => {
  const credentials = { accessToken: 'tok', orgCode: undefined }
  const cases = [
    ['catalog-unauthorized', async () => errorResponse(401)],
    ['catalog-unauthorized', async () => errorResponse(403)],
    ['catalog-http', async () => errorResponse(500)],
    ['catalog-unreachable', async () => { throw new TypeError('fetch failed') }],
    ['catalog-timeout', async () => { throw Object.assign(new Error('aborted'), { name: 'TimeoutError' }) }],
    ['catalog-timeout', async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }) }],
    ['catalog-invalid-json', async () => ({ ok: true, status: 200, async json() { throw new SyntaxError('bad json') } })],
    ['catalog-empty', async () => okResponse({ data: { categories: [{ type: 'chat', models: [] }] } })],
  ]
  for (const [expected, fetchImpl] of cases) {
    const code = await codeOf(() => fetchRaccoonCatalog(credentials, { fetchImpl }))
    assert.equal(code, expected)
  }
})

test('names the configured timeout in the timeout message', async () => {
  try {
    await fetchRaccoonCatalog(
      { accessToken: 'tok', orgCode: undefined },
      {
        timeoutMs: 5000,
        fetchImpl: async () => { throw Object.assign(new Error('aborted'), { name: 'TimeoutError' }) },
      },
    )
    assert.fail('expected a timeout')
  } catch (error) {
    assert.equal(error.code, 'catalog-timeout')
    assert.match(error.message, /5 秒/)
    assert.ok(!error.message.includes('tok'))
  }
})

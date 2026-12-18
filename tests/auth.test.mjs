import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  RaccoonAuthError,
  defaultRaccoonAuthFile,
  readRaccoonCredentials,
  resolveRaccoonAuthFile,
} from '../lib/auth.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'raccoon-auth-'))
test.after(() => { fs.rmSync(root, { recursive: true, force: true }) })

function write(name, content) {
  const file = path.join(root, name)
  fs.writeFileSync(file, content)
  return file
}

function jwt(payload) {
  return ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'sig'].join('.')
}

const nowSeconds = () => Math.floor(Date.now() / 1000)
const validToken = jwt({ exp: nowSeconds() + 3600 })

function codeOf(read) {
  try {
    read()
    return undefined
  } catch (error) {
    assert.ok(error instanceof RaccoonAuthError, `expected RaccoonAuthError, got ${error}`)
    return error.code
  }
}

test('resolves the credential path: setting, then environment, then the app default', () => {
  const home = path.join(root, 'home')
  assert.equal(defaultRaccoonAuthFile(home), path.join(home, '.office-raccoon', 'agent', 'config', 'auth.json'))
  assert.equal(resolveRaccoonAuthFile({ home, env: {} }), defaultRaccoonAuthFile(home))

  const fromEnv = resolveRaccoonAuthFile({ home, env: { DSH_CONNECT_RACCOON_AUTH_FILE: path.join(root, 'env.json') } })
  assert.equal(fromEnv, path.join(root, 'env.json'))

  const explicit = resolveRaccoonAuthFile({
    home,
    env: { DSH_CONNECT_RACCOON_AUTH_FILE: path.join(root, 'env.json') },
    authFile: `  ${path.join(root, 'explicit.json')}  `,
  })
  assert.equal(explicit, path.join(root, 'explicit.json'))

  assert.equal(resolveRaccoonAuthFile({ home, env: { DSH_CONNECT_RACCOON_AUTH_FILE: '   ' } }), defaultRaccoonAuthFile(home))
})

test('reads the access token and leaves a personal account without an organization code', () => {
  const file = write('personal.json', JSON.stringify({ access_token: validToken, office_identity: 'personal' }))
  assert.deepEqual(readRaccoonCredentials(file), { accessToken: validToken, orgCode: undefined })
})

test('accepts the token and auth_token aliases and opaque non-JWT tokens', () => {
  assert.equal(readRaccoonCredentials(write('alias-token.json', JSON.stringify({ token: 'opaque-token' }))).accessToken, 'opaque-token')
  assert.equal(readRaccoonCredentials(write('alias-auth.json', JSON.stringify({ auth_token: ' other-opaque ' }))).accessToken, 'other-opaque')
})

test('derives X-Org-Code from a non-personal office identity, like the desktop client', () => {
  const withIdentity = identity => readRaccoonCredentials(
    write(`identity-${Math.random()}.json`, JSON.stringify({ access_token: validToken, office_identity: identity })),
  ).orgCode
  assert.equal(withIdentity('acme'), 'acme')
  assert.equal(withIdentity('  acme  '), 'acme')
  assert.equal(withIdentity('personal'), undefined)
  assert.equal(withIdentity(''), undefined)
  assert.equal(withIdentity('   '), undefined)
  assert.equal(withIdentity(42), undefined)
  assert.equal(withIdentity('acme\u0000evil'), undefined)
  assert.equal(withIdentity('a'.repeat(1025)), undefined)
})

test('reports a missing credential file separately from an unreadable one', () => {
  assert.equal(codeOf(() => readRaccoonCredentials(path.join(root, 'does-not-exist.json'))), 'auth-file-missing')
  assert.equal(codeOf(() => readRaccoonCredentials(root)), 'auth-file-invalid')
  assert.equal(codeOf(() => readRaccoonCredentials(write('broken.json', '{ not json'))), 'auth-file-invalid')
  assert.equal(codeOf(() => readRaccoonCredentials(write('array.json', '[]'))), 'auth-file-invalid')
  assert.equal(codeOf(() => readRaccoonCredentials(write('null.json', 'null'))), 'auth-file-invalid')
  assert.equal(
    codeOf(() => readRaccoonCredentials(write('huge.json', JSON.stringify({ access_token: validToken, pad: 'x'.repeat(300_000) })))),
    'auth-file-invalid',
  )
})

test('rejects a missing, malformed, or expired access token with a message that never contains it', () => {
  assert.equal(codeOf(() => readRaccoonCredentials(write('empty.json', '{}'))), 'auth-token-missing')
  assert.equal(codeOf(() => readRaccoonCredentials(write('blank.json', JSON.stringify({ access_token: '   ' })))), 'auth-token-missing')
  assert.equal(codeOf(() => readRaccoonCredentials(write('number.json', JSON.stringify({ access_token: 12345 })))), 'auth-token-missing')
  assert.equal(codeOf(() => readRaccoonCredentials(write('space.json', JSON.stringify({ access_token: 'has space' })))), 'auth-token-invalid')
  assert.equal(
    codeOf(() => readRaccoonCredentials(write('long.json', JSON.stringify({ access_token: 'a'.repeat(64 * 1024 + 1) })))),
    'auth-token-invalid',
  )

  for (const [name, token] of [
    ['expired.json', jwt({ exp: nowSeconds() - 60 })],
    ['skew.json', jwt({ exp: nowSeconds() + 10 })],
  ]) {
    const file = write(name, JSON.stringify({ access_token: token }))
    try {
      readRaccoonCredentials(file)
      assert.fail(`expected ${name} to be rejected`)
    } catch (error) {
      assert.equal(error.code, 'auth-token-expired')
      assert.ok(!error.message.includes(token), 'the error message must not contain the token')
    }
  }
})

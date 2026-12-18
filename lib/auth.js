/**
 * Read the 商汤小浣熊 desktop app's existing local login.
 *
 * Pure Node (no Harness or Electron imports) so the rules are unit-testable.
 * The token is only ever returned to the caller for an outbound request; it is
 * never logged and never included in an error message.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const RACCOON_AUTH_FILE_ENV = 'DSH_CONNECT_RACCOON_AUTH_FILE'

const MAX_AUTH_FILE_BYTES = 256 * 1024
const MAX_TOKEN_CHARS = 64 * 1024
const MAX_IDENTITY_CHARS = 1024
const EXPIRY_SKEW_MS = 30_000

const MESSAGES = {
  'auth-file-missing': '未找到商汤小浣熊登录凭据。请先启动并登录商汤小浣熊桌面端，然后重试。',
  'auth-file-invalid': '商汤小浣熊登录凭据无法读取或格式无效。请在桌面端重新登录后重试。',
  'auth-token-missing': '商汤小浣熊登录凭据缺少访问令牌。请在桌面端重新登录后重试。',
  'auth-token-invalid': '商汤小浣熊登录凭据中的访问令牌无效。请在桌面端重新登录后重试。',
  'auth-token-expired': '商汤小浣熊登录已过期。请打开桌面端重新登录，再回到 DSH 重试。',
}

/** A login problem the user can act on; `code` is stable, `message` is safe to show. */
export class RaccoonAuthError extends Error {
  constructor(code) {
    super(MESSAGES[code] ?? MESSAGES['auth-file-invalid'])
    this.name = 'RaccoonAuthError'
    this.code = code
  }
}

/** The desktop app's normal per-user credential location. */
export function defaultRaccoonAuthFile(home = os.homedir()) {
  return path.join(home, '.office-raccoon', 'agent', 'config', 'auth.json')
}

/**
 * Credential path, most specific first: the plugin's `authFile` setting, then
 * the `DSH_CONNECT_RACCOON_AUTH_FILE` environment variable, then the app default.
 */
export function resolveRaccoonAuthFile(options = {}) {
  const explicit = typeof options.authFile === 'string' ? options.authFile.trim() : ''
  if (explicit !== '') return path.resolve(explicit)
  const env = options.env ?? process.env
  const fromEnv = typeof env[RACCOON_AUTH_FILE_ENV] === 'string' ? env[RACCOON_AUTH_FILE_ENV].trim() : ''
  if (fromEnv !== '') return path.resolve(fromEnv)
  return defaultRaccoonAuthFile(options.home)
}

/**
 * Read the access token and, for a non-personal account, the organization code
 * the desktop client sends as `X-Org-Code` so queries and billing name the same
 * organization.
 * @param authFile - credential file to read; defaults to {@link resolveRaccoonAuthFile}.
 * @returns `{ accessToken, orgCode }`; `orgCode` is undefined for personal accounts.
 */
export function readRaccoonCredentials(authFile = resolveRaccoonAuthFile()) {
  let text
  try {
    const stat = fs.statSync(authFile)
    if (!stat.isFile() || stat.size > MAX_AUTH_FILE_BYTES) throw new RaccoonAuthError('auth-file-invalid')
    text = fs.readFileSync(authFile, 'utf8')
  } catch (error) {
    if (error instanceof RaccoonAuthError) throw error
    throw new RaccoonAuthError(error?.code === 'ENOENT' ? 'auth-file-missing' : 'auth-file-invalid')
  }

  let document
  try {
    document = JSON.parse(text)
  } catch {
    throw new RaccoonAuthError('auth-file-invalid')
  }
  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    throw new RaccoonAuthError('auth-file-invalid')
  }

  const candidate = document.access_token || document.token || document.auth_token
  if (typeof candidate !== 'string' || candidate.trim() === '') {
    throw new RaccoonAuthError('auth-token-missing')
  }
  const accessToken = candidate.trim()
  if (accessToken.length > MAX_TOKEN_CHARS || /\s/.test(accessToken)) {
    throw new RaccoonAuthError('auth-token-invalid')
  }
  if (jwtExpired(accessToken)) throw new RaccoonAuthError('auth-token-expired')

  return { accessToken, orgCode: orgCodeOf(document.office_identity) }
}

/**
 * Local expiry check only; signature and authorization remain the server's
 * decision. A token that is not a JWT is left to the server.
 */
function jwtExpired(token) {
  try {
    const part = token.split('.')[1]
    if (!part) return false
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    return typeof payload?.exp === 'number'
      && Number.isFinite(payload.exp)
      && payload.exp * 1000 <= Date.now() + EXPIRY_SKEW_MS
  } catch {
    return false
  }
}

/** The desktop client sends the office identity as `X-Org-Code` unless it is personal. */
function orgCodeOf(value) {
  if (typeof value !== 'string') return undefined
  const identity = value.trim()
  if (identity === '' || identity === 'personal' || identity.length > MAX_IDENTITY_CHARS) return undefined
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(identity)) return undefined
  return identity
}

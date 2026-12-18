/**
 * dsh-connect-raccoon — host half.
 *
 * Adapted from @jamesguooo/dsh-raccoon-connect (MIT, Copyright (c) 2026
 * nk6tnyvw2z-pixel); see THIRD_PARTY_NOTICES.md. The account/QR/credits/settings
 * flows are ported; chat dispatch uses this repository's in-process request
 * framework (request-adapter.js) instead of a loopback shim.
 *
 * The credential is obtained by the settings card: QR-code login (or a pasted
 * token), refreshed on demand.
 *
 * @module dsh-connect-raccoon/host
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import z from '@deepseek-ai/schemastery'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { RaccoonCatalog } from './catalog-store.js'
import { createRaccoonAdapter, RACCOON_PROVIDER, RACCOON_PROVIDER_NAME } from './request-adapter.js'
import { RaccoonCredentialStore } from './account-store.js'
import {
  credentialFromTokens,
  qrLoginUrl,
  RACCOON_LOGIN_PAGE_URL,
  RaccoonClient,
  RaccoonError,
} from './upstream.js'
import { qrSvgDataUrl } from './qr.js'
import { raccoonStateDir } from './paths.js'
import { readRaccoonCredentials, resolveRaccoonAuthFile } from './auth.js'
import { isAccountRestrictionText } from './restrictions.js'
import { DEFAULT_REFRESH_INTERVAL_HOURS, nextRefreshDelayMs, refreshIntervalMs } from './refresh.js'

export const name = 'dsh-connect-raccoon'
// `credentials` is requested opportunistically below so lightweight headless
// profiles (which omit the vault) can still use a desktop-app login.
export const inject = ['llm']

/** Plugin settings, editable in cordis.patch.yml or the settings form. */
export const Config = z.object({
  enabled: z.boolean().default(true)
    .description('是否启用「商汤小浣熊」插件；关闭后不注册供应商，也不提供扫码登录卡片。'),
  authFile: z.string().default('')
    .description('可选：仅作只读后备的商汤小浣熊桌面端登录凭据路径。优先使用设置卡片扫码登录保存到 DSH 凭据库的账号，其次读取此路径或桌面端默认登录态。'),
  refreshIntervalHours: z.number().step(1).min(1).max(168).default(DEFAULT_REFRESH_INTERVAL_HOURS)
    .description('模型目录与账号信息的自动刷新间隔（小时），失败会指数退避最长 24 小时。'),
}).default({}).description('DSH Connect 商汤小浣熊 设置。')

const PLUGIN_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  } catch {
    return '0.0.0'
  }
})()

const ACCOUNT_CACHE_MS = 10_000

/** Base path of this plugin's same-origin card routes. */
const ROUTE_BASE = '/plugins/dsh-connect-raccoon'

const CONTROL_KEY_HEADER = 'x-dsh-connect-raccoon-key'
const LOOPBACK_HOST = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?$/i
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?$/i

/** Per-process control keys, minted once so a fiber hot-reload does not 403 the open card. */
let processKeys
function controlKeys() {
  processKeys ??= {
    login: randomBytes(24).toString('hex'),
    models: randomBytes(24).toString('hex'),
    auth: randomBytes(24).toString('hex'),
  }
  return processKeys
}

/** The guard every state-changing card route shares: a loopback Host and Origin, plus the in-process key. */
function routeGuard(req, key) {
  const host = req.headers.host
  if (typeof host !== 'string' || !LOOPBACK_HOST.test(host)) return false
  const origin = req.headers.origin
  if (origin !== undefined && !LOOPBACK_ORIGIN.test(String(origin))) return false
  const presented = req.headers[CONTROL_KEY_HEADER]
  if (typeof presented !== 'string') return false
  const a = Buffer.from(presented)
  const b = Buffer.from(key)
  return a.length === b.length && timingSafeEqual(a, b)
}

function loopbackRequest(req) {
  const host = req.headers.host
  if (typeof host !== 'string' || !LOOPBACK_HOST.test(host)) return false
  const origin = req.headers.origin
  if (origin !== undefined && !LOOPBACK_ORIGIN.test(String(origin))) return false
  return true
}

/** Read a route body with a hard ceiling. */
async function readRouteBody(req, limit = 65_536) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.length
    if (total > limit) return undefined
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Strip token-like content from a message before it reaches the browser. */
function safeMessage(error) {
  return (error instanceof Error ? error.message : String(error))
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/gu, '[redacted token]')
    .replace(/(\b(?:code|token|pat)=)[^&\s]+/giu, '$1[redacted]')
    .replace(/\bBearer\s+[^\s,]+/giu, 'Bearer [redacted]')
    .replace(/((?:access[_-]?token|refresh[_-]?token|api[_-]?key|password|token)["']?\s*[:=]\s*["']?)[^"'\s,}&]+/giu, '$1[redacted]')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/giu, '[redacted email]')
    .slice(0, 500)
}

function writeJson(res, status, value) {
  if (res.headersSent) {
    res.end()
    return
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

export async function apply(ctx, config = {}) {
  const settings = config ?? {}
  if (settings.enabled === false) {
    ctx.logger?.info?.('dsh-connect-raccoon: disabled by configuration; provider and card are not mounted')
    return
  }
  const stateDir = raccoonStateDir()
  const client = new RaccoonClient()
  const authFile = resolveRaccoonAuthFile({ authFile: settings.authFile })
  const memoryRecords = new Map()
  const credentials = ctx.get('credentials') ?? {
    async readRecord(key) { return memoryRecords.get(key) },
    async modifyRecord(key, modify) {
      const next = await modify(memoryRecords.get(key))
      if (next === undefined) memoryRecords.delete(key)
      else memoryRecords.set(key, next)
      return next
    },
    async deleteRecord(key) { memoryRecords.delete(key) },
  }
  const store = new RaccoonCredentialStore({
    credentials,
    client,
    logger: ctx.logger,
    // Existing desktop logins keep working without scanning again. A vault
    // credential saved by the QR card always takes precedence over this fallback.
    desktop: () => readRaccoonCredentials(authFile),
  })
  const catalog = new RaccoonCatalog({ stateDir, logger: ctx.logger })
  catalog.load()

  const { login: loginKey, models: modelsKey, auth: authKey } = controlKeys()

  const disposers = []
  let pendingLogin
  let accountCache
  let timer
  let stopped = false
  let failures = 0
  const intervalMs = refreshIntervalMs(settings.refreshIntervalHours)

  const refresh = () => {
    built.invalidate()
    try {
      ctx.emit('llm/adapters-updated')
      ctx.emit('llm/models-updated', RACCOON_PROVIDER)
    } catch (error) {
      ctx.logger?.warn?.('dsh-connect-raccoon: model-update notification failed', error)
    }
  }

  /** Bridge the account client's 200109 cooldown and our direct chat guard. */
  const chatGuard = {
    observeError(text) {
      if (!isAccountRestrictionText(text)) return false
      client.noteRateLimit()
      return true
    },
    blockedMessage() {
      return client.isCoolingDown() ? client.rateLimitCooldownError().message : undefined
    },
  }
  const built = createRaccoonAdapter({
    getModels: () => catalog.current(),
    resolveCredentials: async () => {
      const credential = await store.fresh()
      if (credential === undefined) {
        throw new LlmError('尚未登录商汤小浣熊。请到 设置 → 插件设置 → 小浣熊 扫码登录，或先登录小浣熊桌面端。', 'AUTH')
      }
      return { accessToken: credential.accessToken, orgCode: credential.orgCode }
    },
    restrictionGuard: chatGuard,
    resolveAttachments: () => ctx.get('attachments'),
  })

  try {
    disposers.push(ctx.llm.registerAdapter([RACCOON_PROVIDER], built.adapter))
  } catch (error) {
    ctx.logger?.error?.('dsh-connect-raccoon: registerAdapter failed', error)
  }
  try {
    disposers.push(ctx.llm.registerConfigurableProviders([{
      provider: RACCOON_PROVIDER,
      displayName: RACCOON_PROVIDER_NAME,
      settingsNs: ctx.fiber?.entry?.options?.id ?? name,
      settingsPath: [],
      declared: false,
    }]))
  } catch (error) {
    ctx.logger?.error?.('dsh-connect-raccoon: provider settings failed', error)
  }
  ctx.effect(() => () => {
    stopped = true
    if (timer !== undefined) clearTimeout(timer)
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // A disposer that throws must not stop the others.
      }
    }
  })

  const readSession = async () => {
    try {
      const credential = await store.fresh()
      if (credential === undefined) return { state: 'signed-out' }
      return { state: 'signed-in', credential }
    } catch (error) {
      return { state: 'expired', error: safeMessage(error) }
    }
  }

  const syncVisibility = async session => {
    const visible = session.state === 'signed-in'
    if (catalog.isVisible() !== visible) {
      catalog.setVisible(visible)
      refresh()
    }
    return visible
  }

  const refreshCatalog = async () => {
    const session = await readSession()
    if (!(await syncVisibility(session))) return false
    const ok = await catalog.refresh(client, session.credential)
    refresh()
    return ok
  }

  const refreshCycle = async () => {
    accountCache = undefined
    const ok = await refreshCatalog()
    if (stopped) return
    failures = ok ? 0 : failures + 1
    scheduleRefresh()
  }
  const scheduleRefresh = () => {
    if (stopped) return
    timer = setTimeout(() => { void refreshCycle() }, nextRefreshDelayMs(intervalMs, failures))
    timer.unref?.()
  }
  ctx.effect(() => () => {
    stopped = true
    if (timer !== undefined) clearTimeout(timer)
  })

  const accountInfo = async credential => {
    if (accountCache !== undefined && Date.now() - accountCache.at < ACCOUNT_CACHE_MS) return accountCache
    const next = { at: Date.now(), profile: null, profileError: undefined, credits: null, creditsError: undefined }
    try {
      next.profile = await client.userInfo(credential)
    } catch (error) {
      next.profileError = safeMessage(error)
    }
    try {
      next.credits = await client.balance(credential)
    } catch (error) {
      next.creditsError = safeMessage(error)
    }
    accountCache = next
    return next
  }

  const statusDocument = async () => {
    const session = await readSession()
    const visible = await syncVisibility(session)
    const account = visible ? await accountInfo(session.credential) : {}
    return {
      status: 'ok',
      version: PLUGIN_VERSION,
      provider: RACCOON_PROVIDER,
      displayName: RACCOON_PROVIDER_NAME,
      auth: {
        state: session.state,
        ...(session.credential?.source === undefined ? {} : { source: session.credential.source }),
        canLogout: session.credential?.source === 'vault',
        ...(session.error === undefined ? {} : { error: session.error }),
      },
      profile: account.profile ?? null,
      profileError: account.profileError,
      credits: account.credits ?? null,
      creditsError: account.creditsError,
      catalog: catalog.snapshot(),
      loginKey,
      modelsKey,
      authKey,
    }
  }

  // First pass restores visibility and upgrades the cached catalog to live;
  // later passes use our configured interval and exponential failure backoff.
  void refreshCycle().catch(error => ctx.logger?.warn?.('dsh-connect-raccoon: startup refresh failed', error))

  //#region card routes
  const statusHandler = (req, res) => {
    if (req.method !== 'GET') {
      res.statusCode = 405
      res.end()
      return
    }
    if (!loopbackRequest(req)) {
      res.statusCode = 403
      res.end()
      return
    }
    void statusDocument().then(doc => writeJson(res, 200, doc)).catch(error => {
      ctx.logger?.warn?.('dsh-connect-raccoon: status route failed', error)
      if (!res.headersSent) writeJson(res, 500, { error: safeMessage(error) })
    })
  }

  const createPendingLogin = async () => {
    const qr = await client.createQr()
    const authUrl = qrLoginUrl(qr.scanPath, qr.qrcodeCode)
    let qrImage
    try {
      qrImage = qrSvgDataUrl(authUrl)
    } catch (error) {
      ctx.logger?.warn?.('dsh-connect-raccoon: QR render failed', error)
    }
    return {
      code: qr.qrcodeCode,
      authUrl,
      qrImage,
      startedAt: Date.now(),
      expiresAt: Date.now() + qr.expiresIn * 1000,
      pollInterval: qr.pollInterval,
      stage: 'waiting',
    }
  }

  const pendingLoginPayload = pending => ({
    status: 'pending',
    stage: pending.stage ?? 'waiting',
    authUrl: pending.authUrl,
    qrImage: pending.qrImage,
    loginPageUrl: RACCOON_LOGIN_PAGE_URL,
    ...(pending.pollInterval === undefined ? {} : { pollInterval: pending.pollInterval }),
  })

  /** Best-effort server-side invalidation of a QR code we are dropping. */
  const cancelPendingQr = pending => {
    if (pending === undefined) return
    void client.cancelQr(pending.code).catch(error => {
      ctx.logger?.warn?.('dsh-connect-raccoon: QR cancel failed', error)
    })
  }

  const loginHandler = async (req, res) => {
    if (req.method !== 'POST' || !routeGuard(req, loginKey)) {
      res.statusCode = req.method === 'POST' ? 403 : 405
      res.end()
      return
    }
    let action
    try {
      action = JSON.parse((await readRouteBody(req)) ?? '')
    } catch {
      res.statusCode = 400
      res.end()
      return
    }
    try {
      switch (action?.action) {
        case 'begin': {
          cancelPendingQr(pendingLogin)
          pendingLogin = undefined
          try {
            pendingLogin = await createPendingLogin()
          } catch (error) {
            writeJson(res, 200, { status: 'error', code: 'qr_create_failed', error: safeMessage(error) })
            return
          }
          writeJson(res, 200, pendingLoginPayload(pendingLogin))
          return
        }
        case 'poll': {
          if (pendingLogin === undefined) {
            writeJson(res, 200, { status: 'error', code: 'no_login', error: '登录已取消，请重新开始' })
            return
          }
          let result
          try {
            result = await client.pollQr(pendingLogin.code)
          } catch (error) {
            ctx.logger?.warn?.('dsh-connect-raccoon: login poll failed', error)
            // An expired QR code is terminal: rotate to a fresh one instead of
            // leaving the card stuck on a dead code.
            if (error instanceof RaccoonError && error.code === 'AUTH_QRCODE_EXPIRED') {
              pendingLogin = undefined
              try {
                pendingLogin = await createPendingLogin()
              } catch (createError) {
                writeJson(res, 200, { status: 'error', code: 'qr_create_failed', error: safeMessage(createError) })
                return
              }
              writeJson(res, 200, { ...pendingLoginPayload(pendingLogin), stage: 'refreshed', reason: 'expired' })
              return
            }
            // Keep the login alive across a transient upstream failure, but tell the
            // card what happened so a stuck scan never looks like a frozen UI.
            writeJson(res, 200, { ...pendingLoginPayload(pendingLogin), warning: safeMessage(error) })
            return
          }
          const status = result.status
          if (status === 'success') {
            if (result.accessToken === '') {
              cancelPendingQr(pendingLogin)
              pendingLogin = undefined
              writeJson(res, 200, { status: 'error', code: 'no_token', error: '上游登录成功但没有返回 Token，请重新扫码' })
              return
            }
            pendingLogin = undefined
            try {
              await client.confirmSession(result.accessToken)
            } catch (error) {
              writeJson(res, 200, { status: 'error', code: 'confirm_failed', error: safeMessage(error) })
              return
            }
            const credential = credentialFromTokens(result.accessToken, result.refreshToken)
            await store.save(credential)
            accountCache = undefined
            catalog.setVisible(true)
            refresh()
            void catalog.refresh(client, credential).then(() => refresh()).catch(() => {})
            writeJson(res, 200, { status: 'complete' })
            return
          }
          // Mirror the site's own flow: `logging` means waiting for phone
          // confirmation; `canceled` (or the server-side expiry) rotates the
          // code immediately.
          if (result.pollInterval !== undefined) pendingLogin.pollInterval = result.pollInterval
          const shouldRotate = status === 'canceled' ||
            Date.now() >= pendingLogin.expiresAt
          if (shouldRotate) {
            const reason = status === 'canceled' ? 'canceled' : 'expired'
            cancelPendingQr(pendingLogin)
            try {
              pendingLogin = await createPendingLogin()
            } catch (error) {
              pendingLogin = undefined
              writeJson(res, 200, { status: 'error', code: 'qr_create_failed', error: safeMessage(error) })
              return
            }
            writeJson(res, 200, { ...pendingLoginPayload(pendingLogin), stage: 'refreshed', reason })
            return
          }
          pendingLogin.stage = status === 'logging' ? 'confirm' : 'waiting'
          writeJson(res, 200, pendingLoginPayload(pendingLogin))
          return
        }
        case 'cancel': {
          cancelPendingQr(pendingLogin)
          pendingLogin = undefined
          res.statusCode = 204
          res.end()
          return
        }
        default: {
          res.statusCode = 400
          res.end()
        }
      }
    } catch (error) {
      writeJson(res, 500, { status: 'error', error: safeMessage(error) })
    }
  }

  const modelsHandler = async (req, res) => {
    if (req.method !== 'POST' || !routeGuard(req, modelsKey)) {
      res.statusCode = req.method === 'POST' ? 403 : 405
      res.end()
      return
    }
    let action
    try {
      action = JSON.parse((await readRouteBody(req)) ?? '')
    } catch {
      res.statusCode = 400
      res.end()
      return
    }
    try {
      switch (action?.action) {
        case 'set-model': {
          if (typeof action.model !== 'string' || action.model === '') {
            res.statusCode = 400
            res.end()
            return
          }
          const disabled = new Set(catalog.disabled())
          if (action.enabled === true) disabled.delete(action.model)
          else disabled.add(action.model)
          catalog.setDisabledModels([...disabled])
          refresh()
          res.statusCode = 204
          res.end()
          return
        }
        case 'set-all': {
          const enabled = action.enabled === true
          catalog.setDisabledModels(enabled ? [] : catalog.all().map(model => model.id))
          refresh()
          res.statusCode = 204
          res.end()
          return
        }
        case 'refresh': {
          await refreshCatalog()
          res.statusCode = 204
          res.end()
          return
        }
        default: {
          res.statusCode = 400
          res.end()
        }
      }
    } catch (error) {
      writeJson(res, 500, { error: safeMessage(error) })
    }
  }

  const authHandler = async (req, res) => {
    if (req.method !== 'POST' || !routeGuard(req, authKey)) {
      res.statusCode = req.method === 'POST' ? 403 : 405
      res.end()
      return
    }
    let action
    try {
      action = JSON.parse((await readRouteBody(req)) ?? '')
    } catch {
      res.statusCode = 400
      res.end()
      return
    }
    try {
      switch (action?.action) {
        case 'logout': {
          cancelPendingQr(pendingLogin)
          pendingLogin = undefined
          await store.clear()
          accountCache = undefined
          const session = await readSession()
          await syncVisibility(session)
          refresh()
          res.statusCode = 204
          res.end()
          return
        }
        case 'import-token': {
          const credential = await store.importToken(action.token, typeof action.refreshToken === 'string' ? action.refreshToken : '')
          accountCache = undefined
          catalog.setVisible(true)
          refresh()
          void catalog.refresh(client, credential).then(() => refresh()).catch(() => {})
          res.statusCode = 204
          res.end()
          return
        }
        case 'reward': {
          const credential = await store.fresh()
          if (credential === undefined) {
            writeJson(res, 401, { error: '尚未登录小浣熊' })
            return
          }
          const result = await client.grantLoginReward(credential)
          accountCache = undefined
          writeJson(res, 200, result)
          return
        }
        case 'refresh': {
          cancelPendingQr(pendingLogin)
          pendingLogin = undefined
          accountCache = undefined
          writeJson(res, 200, await statusDocument())
          return
        }
        default: {
          res.statusCode = 400
          res.end()
        }
      }
    } catch (error) {
      writeJson(res, 400, { error: safeMessage(error) })
    }
  }

  // Deferred injection: a headless host without the webServer service simply
  // runs without the settings card.
  ctx.inject(['webServer'], webCtx => {
    webCtx.effect(() => {
      const a = webCtx.webServer.register({ kind: 'exact', path: `${ROUTE_BASE}/status`, handler: statusHandler })
      const b = webCtx.webServer.register({ kind: 'exact', path: `${ROUTE_BASE}/login`, handler: loginHandler })
      const c = webCtx.webServer.register({ kind: 'exact', path: `${ROUTE_BASE}/models`, handler: modelsHandler })
      const d = webCtx.webServer.register({ kind: 'exact', path: `${ROUTE_BASE}/auth`, handler: authHandler })
      return () => {
        a()
        b()
        c()
        d()
      }
    }, 'dsh-connect-raccoon: web routes')
  })
  //#endregion
}

export default { name, inject, apply }

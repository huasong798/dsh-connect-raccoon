/**
 * Raccoon's account-level risk-control answer.
 *
 * HTTP 429 with business code 200109 is not an ordinary throughput limit: the
 * vendor has temporarily restricted the account as suspected "abnormal or
 * non-official client access". It lifts on its own after a few hours and the
 * vendor warns that early recovery is unsupported. Asking again while
 * restricted is itself counted as abnormal, so callers must stop sending and
 * let the cooldown pass instead of retrying like an ordinary 429.
 */

export const RACCOON_RESTRICTED_CODE = 200109

/** Conservative client-side rest: "a few hours" with no early lift. */
export const RESTRICTION_COOLDOWN_MS = 3 * 60 * 60 * 1000

/** Whether an upstream error body/message names the 200109 account restriction. */
export function isAccountRestrictionText(text) {
  if (typeof text !== 'string' || text === '') return false
  return /(?:\[|\b|["':=])200109(?:[\]]|\b)/.test(text) || text.includes('非官方客户端访问')
}

/**
 * Client-side account-restriction state for one plugin instance. It is not
 * persisted: after a DSH restart the first refused request teaches it again,
 * and the retry policy (which excludes RATE_LIMIT) prevents amplification.
 */
export function createAccountRestrictionGuard(options = {}) {
  const now = options.now ?? Date.now
  const cooldownMs = options.cooldownMs ?? RESTRICTION_COOLDOWN_MS
  let restrictedUntil = 0
  let reported = false

  return {
    /** Record an error; returns true when it was the account-level restriction. */
    observeError(text, at = now()) {
      if (!isAccountRestrictionText(text)) return false
      const until = at + cooldownMs
      if (until > restrictedUntil) restrictedUntil = until
      reported = true
      return true
    },
    /** The local explanation to return without touching the network, or undefined. */
    blockedMessage(at = now()) {
      if (!reported || at >= restrictedUntil) return undefined
      const minutes = Math.max(1, Math.ceil((restrictedUntil - at) / 60_000))
      let when = ''
      try {
        when = new Date(restrictedUntil).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
      } catch {
        when = new Date(restrictedUntil).toISOString()
      }
      return `商汤小浣熊账号已被上游临时限制使用（200109）。插件已暂停向该账号发送请求约 ${minutes} 分钟`
        + `${when === '' ? '' : `（不早于 ${when}）`}，以免延长限制。`
        + '上游提示该限制会在几小时后自动解除且不支持提前恢复，请等待后再试；不要连续点击重试。'
    },
    /** Read-only view for diagnostics and tests. */
    snapshot(at = now()) {
      return { reported, restrictedUntil, active: reported && at < restrictedUntil }
    },
  }
}

/**
 * Refresh scheduling for the live model catalog. Pure, so the backoff is
 * unit-tested without timers.
 */

const HOUR_MS = 60 * 60 * 1000
export const DEFAULT_REFRESH_INTERVAL_HOURS = 6
export const MAX_REFRESH_DELAY_MS = 24 * HOUR_MS

/** Clamp a configured refresh interval to a sane range; anything invalid keeps the default. */
export function refreshIntervalMs(hours) {
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0) return DEFAULT_REFRESH_INTERVAL_HOURS * HOUR_MS
  return Math.min(Math.max(hours, 1 / 60), 168) * HOUR_MS
}

/**
 * Delay before the next catalog read. Each consecutive failure doubles the
 * wait up to a 24-hour ceiling, so an expired login or an outage does not
 * retry on the normal cadence forever; one success resets the count.
 * @param baseMs - the configured interval.
 * @param failures - consecutive failures since the last success.
 * @param random - uniform `[0, 1)` source, injected for deterministic tests.
 */
export function nextRefreshDelayMs(baseMs, failures, random = Math.random) {
  const attempts = Number.isFinite(failures) && failures > 0 ? Math.min(Math.floor(failures), 4) : 0
  const escalated = baseMs * 2 ** attempts
  const capped = Math.min(escalated, Math.max(baseMs, MAX_REFRESH_DELAY_MS))
  // ±10% jitter so several hosts started together do not retry in lockstep.
  return Math.round(capped * (0.9 + random() * 0.2))
}

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_REFRESH_INTERVAL_HOURS,
  MAX_REFRESH_DELAY_MS,
  nextRefreshDelayMs,
  refreshIntervalMs,
} from '../lib/refresh.js'

const HOUR = 60 * 60 * 1000

test('falls back to six hours for a missing or invalid interval and clamps the rest', () => {
  for (const value of [undefined, null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, '6']) {
    assert.equal(refreshIntervalMs(value), DEFAULT_REFRESH_INTERVAL_HOURS * HOUR)
  }
  assert.equal(refreshIntervalMs(1), HOUR)
  assert.equal(refreshIntervalMs(0.001), HOUR / 60)
  assert.equal(refreshIntervalMs(1000), 168 * HOUR)
})

test('doubles the wait per consecutive failure and resets on success', () => {
  const base = 6 * HOUR
  const at = failures => nextRefreshDelayMs(base, failures, () => 0.5)
  assert.equal(at(0), base)
  assert.equal(at(1), 2 * base)
  assert.equal(at(2), 4 * base)
  assert.equal(at(3), 4 * base)
  assert.equal(at(99), 4 * base)
  assert.equal(nextRefreshDelayMs(HOUR, 4, () => 0.5), 16 * HOUR)
  assert.equal(nextRefreshDelayMs(base, -1, () => 0.5), base)
  assert.equal(nextRefreshDelayMs(base, Number.NaN, () => 0.5), base)
})

test('caps the wait at 24 hours and keeps a ten percent jitter', () => {
  const base = 12 * HOUR
  assert.equal(nextRefreshDelayMs(base, 4, () => 0.5), MAX_REFRESH_DELAY_MS)
  assert.equal(nextRefreshDelayMs(base, 0, () => 0), Math.round(base * 0.9))
  assert.equal(nextRefreshDelayMs(base, 0, () => 0.999), Math.round(base * 1.0998))
  for (const failures of [0, 1, 2, 3, 4]) {
    for (const random of [0, 0.25, 0.5, 0.75, 0.999]) {
      const delay = nextRefreshDelayMs(base, failures, () => random)
      assert.ok(delay <= Math.round(MAX_REFRESH_DELAY_MS * 1.1), `delay ${delay} exceeds the jittered ceiling`)
    }
  }
})

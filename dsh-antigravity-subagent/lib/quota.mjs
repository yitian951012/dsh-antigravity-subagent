/**
 * lib/quota.mjs — `agy usage --json` parsing + a TTL / single-flight probe (plan O-4).
 *
 * Rules this module exists to enforce (安全基线 §6.4 / A-6):
 *  - Only the host ever runs `agy usage`; callers get a cached sample.
 *  - Failure NEVER fabricates numbers: no `remaining_fraction: 0` for "unknown".
 *    A failed sample returns `buckets: []` and health `error` / `unauth`; the panel
 *    renders `—`. A real 0 from the API is kept as 0 — that is data, not failure.
 *  - Anything echoed back for diagnostics is an excerpt: control characters and
 *    credential-shaped strings stripped, capped at 300 chars.
 *  - Single-flight + failure cooldown, so a broken CLI cannot become a retry storm.
 *
 * Health is exactly `'ok' | 'unauth' | 'error'`. `unauth` is split out because its
 * fix is different for the user (sign in) from every other failure (retry / bug).
 */

import { Buffer } from 'node:buffer'

export const QUOTA_CACHE_TTL_MS = 300_000
export const QUOTA_FAILURE_COOLDOWN_MS = 60_000

const AUTH_PATTERNS = [
  /please sign in/i,
  /sign in to continue/i,
  /authentication required/i,
  /not authenticated/i,
  /unauthori[sz]ed/i,
  /login required/i,
  /eligibility check failed/i,
  /not eligible for antigravity/i,
]

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

const finiteNumber = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const nonEmptyString = (value) => (typeof value === 'string' && value.length > 0 ? value : null)

function matchesAuth(text) {
  if (typeof text !== 'string' || text.length === 0) return false
  return AUTH_PATTERNS.some((pattern) => pattern.test(text))
}

/**
 * One-line, scrubbed excerpt of whatever the CLI printed. This is the only place a
 * raw response body is allowed to influence output, and it never leaves unscrubbed.
 */
export function scrubExcerpt(value, maxLength = 300) {
  let text = String(value ?? '')
  text = text.replace(/\u001B\[[0-9;]*[A-Za-z]/g, '') // ANSI colour
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ') // control chars
  text = text.replace(/\s+/g, ' ').trim()
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[redacted]')
  text = text.replace(/\b(ya29|AIza|ghp_|gho_|sk-)[A-Za-z0-9._-]{6,}/g, '[redacted]')
  if (text.length === 0) return ''
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text
}

function textOfInput(input) {
  if (typeof input === 'string') return input
  if (input instanceof Uint8Array) return Buffer.from(input).toString('utf8')
  return null
}

/** `reset_time` is documented as ISO; be tolerant of seconds/ms epochs, reject junk. */
function parseResetTime(value) {
  if (typeof value === 'string' && value.length > 0) {
    const ms = Date.parse(value)
    if (Number.isFinite(ms)) return { resetAt: new Date(ms).toISOString(), resetAtMs: ms }
    return { resetAt: null, resetAtMs: null }
  }
  const number = finiteNumber(value)
  if (number !== null && number > 0) {
    const ms = number > 1e11 ? number : number * 1000
    return { resetAt: new Date(ms).toISOString(), resetAtMs: ms }
  }
  return { resetAt: null, resetAtMs: null }
}

function mapBucket(bucket, groupName) {
  if (!isObject(bucket)) return null
  const id = nonEmptyString(bucket.id)
  const name = nonEmptyString(bucket.name)
  if (!id && !name) return null

  const fraction = finiteNumber(bucket.remaining_fraction ?? bucket.remainingFraction)
  const reset = parseResetTime(bucket.reset_time ?? bucket.resetTime)

  return {
    id,
    name,
    window: nonEmptyString(bucket.window),
    group: groupName,
    // null means "unknown, show —"; only a finite API value ever becomes a number.
    remainingFraction: fraction === null ? null : Math.min(1, Math.max(0, fraction)),
    resetAt: reset.resetAt,
    resetAtMs: reset.resetAtMs,
  }
}

/**
 * Parse the output of `agy usage --json`.
 *
 * Accepts the parsed object or the raw stdout text (a JSON string, or the human
 * message the CLI prints when it refuses to work).
 *
 * @param {unknown} input parsed JSON, raw stdout, or anything else
 * @param {{now?:()=>number}} [options] injectable clock for `sampledAt`
 * @returns {{health:'ok'|'unauth'|'error', buckets:Array<object>, sampledAt:number,
 *            source?:'json'|'text', error?:{code:string, excerpt?:string}}}
 */
export function parseUsageJson(input, options = {}) {
  const now = typeof options.now === 'function' ? options.now : Date.now
  const sampledAt = now()

  const fail = (health, code, extra) => ({
    health,
    buckets: [],
    sampledAt,
    error: { code, ...(extra ?? {}) },
  })

  let payload = input
  let source = 'json'
  const rawText = textOfInput(input)

  if (rawText !== null) {
    const trimmed = rawText.trim()
    if (trimmed.length === 0) return fail('error', 'empty_response')
    try {
      payload = JSON.parse(trimmed)
      source = 'text'
    } catch {
      const excerpt = scrubExcerpt(trimmed)
      if (matchesAuth(trimmed)) return fail('unauth', 'auth_required', { excerpt })
      return fail('error', 'unparseable_response', { excerpt })
    }
  } else if (!isObject(input)) {
    return fail('error', 'unsupported_input')
  }

  if (!isObject(payload)) {
    const excerpt = typeof payload === 'string' ? scrubExcerpt(payload) : undefined
    return fail('error', 'unexpected_shape', excerpt ? { excerpt } : undefined)
  }

  // A CLI that reports its own failure still exits nonzero: classify before parsing.
  const errorBlob = payload.error ?? payload.errors ?? null
  if (errorBlob !== null && errorBlob !== undefined) {
    const text = typeof errorBlob === 'string' ? errorBlob : JSON.stringify(errorBlob)
    const excerpt = scrubExcerpt(text)
    if (matchesAuth(text)) return fail('unauth', 'auth_required', { excerpt })
    return fail('error', 'tool_reported_error', { excerpt })
  }
  if (typeof payload.message === 'string' && matchesAuth(payload.message)) {
    return fail('unauth', 'auth_required', { excerpt: scrubExcerpt(payload.message) })
  }

  const data = payload.command?.data ?? payload.data ?? payload
  const hasGroupsArray = isObject(data) && Array.isArray(data.groups)
  const groups = hasGroupsArray ? data.groups : []

  const buckets = []
  for (const group of groups) {
    if (!isObject(group)) continue
    const groupName = nonEmptyString(group.name)
    const list = Array.isArray(group.buckets) ? group.buckets : []
    for (const bucket of list) {
      const mapped = mapBucket(bucket, groupName)
      if (mapped) buckets.push(mapped)
    }
  }

  if (buckets.length > 0) return { health: 'ok', buckets, sampledAt, source }

  // Nothing usable: say why, most actionable cause first, and never a 0% bucket.
  // agy 1.5.27 reports a refusal as `status: 'ERROR'` plus a human `response`
  // (verified 2026-12-10) — it does not use `error`/`message`, so both are evidence.
  const responseText = typeof payload.response === 'string' ? payload.response : ''
  const statusText = typeof payload.status === 'string' ? payload.status : ''
  const statusFailed = statusText.length > 0 && !/^(success|ok|completed)$/i.test(statusText)
  const hints = [responseText, typeof payload.message === 'string' ? payload.message : '']
    .filter((part) => part.length > 0)
    .join('\n')

  if (matchesAuth(hints)) return fail('unauth', 'auth_required', { excerpt: scrubExcerpt(hints) })
  if (statusFailed) {
    return fail('error', 'command_failed', {
      status: statusText,
      ...(responseText ? { excerpt: scrubExcerpt(responseText) } : {}),
    })
  }
  if (!hasGroupsArray) {
    return responseText
      ? fail('error', 'no_groups', { excerpt: scrubExcerpt(responseText) })
      : fail('error', 'missing_groups')
  }
  return fail('error', 'no_buckets')
}

/**
 * Host-side quota probe: TTL cache + single-flight + failure cooldown.
 *
 * `run` is the only side effect (spawn `agy usage --json`); it may resolve to the
 * parsed object or the raw stdout text, and may throw. `get()` never rejects.
 *
 * @param {{run:() => Promise<unknown>|unknown, ttlMs?:number, failureCooldownMs?:number,
 *          now?:()=>number}} options
 */
export function createQuotaProbe(options = {}) {
  if (typeof options.run !== 'function') {
    throw new TypeError('createQuotaProbe requires a run() function that samples `agy usage --json`')
  }
  const run = options.run
  const ttlMs = Number.isFinite(options.ttlMs) && options.ttlMs >= 0 ? options.ttlMs : QUOTA_CACHE_TTL_MS
  const failureCooldownMs =
    Number.isFinite(options.failureCooldownMs) && options.failureCooldownMs >= 0
      ? options.failureCooldownMs
      : QUOTA_FAILURE_COOLDOWN_MS
  const now = typeof options.now === 'function' ? options.now : Date.now

  /** @type {null | {result:object, at:number}} */
  let cache = null
  /** @type {null | Promise<object>} */
  let inflight = null
  let failures = 0
  let lastFailureAt = 0

  function present(result, cached) {
    return {
      ...result,
      cached,
      ageMs: cached && cache ? Math.max(0, now() - cache.at) : 0,
    }
  }

  function degradedSample(code, extra) {
    return {
      health: 'error',
      buckets: [],
      sampledAt: now(),
      error: { code, ...(extra ?? {}) },
      cached: false,
      ageMs: 0,
      degraded: true,
    }
  }

  /**
   * @returns {Promise<object>} a quota result; `buckets` is `[]` for any non-ok health
   */
  async function get() {
    const at = now()

    if (cache && at - cache.at < ttlMs) return present(cache.result, true)
    if (inflight) return inflight

    // Circuit breaker: one failure buys a quiet period instead of a spawn per poll.
    if (failures > 0 && at - lastFailureAt < failureCooldownMs) {
      if (cache) return present(cache.result, true)
      return degradedSample('cooldown', { failures, retryInMs: Math.max(0, failureCooldownMs - (at - lastFailureAt)) })
    }

    inflight = (async () => {
      try {
        const raw = await run()
        const result = parseUsageJson(raw, { now })
        if (result.health === 'ok') {
          cache = { result, at: now() }
          failures = 0
        } else {
          // A failed sample must not be papered over with the previous good one:
          // the panel shows `—` (A-6), so the stale numbers are dropped, not served.
          failures += 1
          lastFailureAt = now()
          cache = null
        }
        return present(result, false)
      } catch (error) {
        failures += 1
        lastFailureAt = now()
        cache = null
        return degradedSample('probe_failed', {
          message: scrubExcerpt(error instanceof Error ? error.message : String(error)),
        })
      } finally {
        inflight = null
      }
    })()

    return inflight
  }

  function reset() {
    cache = null
    inflight = null
    failures = 0
    lastFailureAt = 0
  }

  return { get, reset }
}

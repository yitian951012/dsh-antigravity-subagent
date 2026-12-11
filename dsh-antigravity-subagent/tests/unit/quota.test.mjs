/**
 * O-4 unit tests: `agy usage --json` parsing + the TTL / single-flight / failure-cooldown
 * probe wrapper. Fixtures are inline (shape copied from the 2026-12-09 `agy usage --json`
 * sample in docs/plans/visualization-plan.md §2.5), so no agy binary and no auth needed.
 *
 * Contracts asserted here:
 *  - `command.data.groups[].buckets[]` flattens to id/name/window/group/remainingFraction/resetAt;
 *  - health is exactly 'ok' | 'unauth' | 'error';
 *  - failure NEVER synthesizes a 0% bucket (A-6: 失败显示 —, 绝不显示 0) — buckets come back empty;
 *  - a real `remaining_fraction: 0` from the API is preserved as 0 (data, not failure);
 *  - error excerpts are sanitized (no tokens, no control characters) and short;
 *  - the probe caches for TTL, single-flights concurrent callers, and does not retry-storm.
 *
 * Run: `node --test tests/unit/quota.test.mjs` from dsh-antigravity-subagent/.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { QUOTA_CACHE_TTL_MS, createQuotaProbe, parseUsageJson } from '../../lib/quota.mjs'

const NOW = 1796600000000

const USAGE_JSON = {
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 0.988,
              reset_time: '2026-12-14T01:50:33Z',
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 1,
              reset_time: '2026-12-09T09:37:06Z',
            },
          ],
        },
      ],
    },
  },
}

const fixedNow = () => NOW

test('parses the real usage payload into two buckets', () => {
  const result = parseUsageJson(USAGE_JSON, { now: fixedNow })
  assert.equal(result.health, 'ok')
  assert.equal(result.sampledAt, NOW)
  assert.equal(result.buckets.length, 2)

  const [weekly, fiveHour] = result.buckets
  assert.equal(weekly.id, 'gemini-weekly')
  assert.equal(weekly.name, 'Weekly Limit Remaining')
  assert.equal(weekly.window, 'weekly')
  assert.equal(weekly.group, 'Gemini Models')
  assert.equal(weekly.remainingFraction, 0.988)
  assert.equal(weekly.resetAt, '2026-12-14T01:50:33.000Z')
  assert.equal(weekly.resetAtMs, Date.parse('2026-12-14T01:50:33Z'))

  assert.equal(fiveHour.id, 'gemini-5h')
  assert.equal(fiveHour.remainingFraction, 1)
  assert.equal(fiveHour.window, '5h')
})

test('accepts the raw JSON string the CLI prints', () => {
  const result = parseUsageJson(JSON.stringify(USAGE_JSON), { now: fixedNow })
  assert.equal(result.health, 'ok')
  assert.equal(result.buckets.length, 2)
  assert.equal(result.source, 'text')
})

test('flattens multiple groups and keeps the group name', () => {
  const result = parseUsageJson(
    {
      command: {
        name: 'usage',
        data: {
          groups: [
            { name: 'Gemini Models', buckets: [{ id: 'g-5h', window: '5h', remaining_fraction: 0.5 }] },
            { name: 'Claude Models', buckets: [{ id: 'c-weekly', window: 'weekly', remaining_fraction: 0.25 }] },
          ],
        },
      },
    },
    { now: fixedNow },
  )
  assert.equal(result.buckets.length, 2)
  assert.deepEqual(result.buckets.map((bucket) => bucket.group), ['Gemini Models', 'Claude Models'])
})

test('a real remaining_fraction of 0 is preserved, not treated as failure', () => {
  const result = parseUsageJson(
    { command: { data: { groups: [{ name: 'g', buckets: [{ id: 'exhausted', window: '5h', remaining_fraction: 0 }] }] } } },
    { now: fixedNow },
  )
  assert.equal(result.health, 'ok')
  assert.equal(result.buckets[0].remainingFraction, 0)
})

test('a missing remaining_fraction becomes null, never 0', () => {
  const result = parseUsageJson(
    { command: { data: { groups: [{ name: 'g', buckets: [{ id: 'no-frac', window: '5h' }] }] } } },
    { now: fixedNow },
  )
  assert.equal(result.health, 'ok')
  assert.equal(result.buckets[0].remainingFraction, null)
})

test('a malformed payload degrades to error with no buckets at all', () => {
  for (const bad of [
    {},
    { command: {} },
    { command: { data: {} } },
    { command: { data: { groups: [] } } },
    { command: { data: { groups: [{ name: 'g', buckets: [] }] } } },
    { command: { data: { groups: [{ name: 'g' }] } } },
    [],
    42,
    null,
    undefined,
    '',
    '   ',
  ]) {
    const result = parseUsageJson(bad, { now: fixedNow })
    assert.notEqual(result.health, 'ok')
    assert.ok(Array.isArray(result.buckets))
    assert.equal(result.buckets.length, 0, `no zero-filled buckets for ${JSON.stringify(bad)}`)
    assert.ok(result.error && typeof result.error.code === 'string')
    assert.equal(result.sampledAt, NOW)
  }
})

test('"Please sign in" in the response text is classified as unauth, with a sanitized excerpt', () => {
  const result = parseUsageJson('Error: Please sign in to continue.\n\tat cli/main.ts:1:1', { now: fixedNow })
  assert.equal(result.health, 'unauth')
  assert.equal(result.buckets.length, 0)
  assert.equal(result.error.code, 'auth_required')
  assert.ok(result.error.excerpt.includes('Please sign in'))
  assert.ok(!result.error.excerpt.includes('\n'))
})

test('the eligibility failure text is also classified as unauth', () => {
  const text = 'Eligibility check failed: Your current account is not eligible for Antigravity.'
  assert.equal(parseUsageJson(text, { now: fixedNow }).health, 'unauth')
  assert.equal(parseUsageJson('{"error":{"message":"Authentication required"}}', { now: fixedNow }).health, 'unauth')
})

// The shape below is a faithful copy of a real `agy usage --json` at 1.5.27 (post-auth,
// 2026-12-10). It adds `status`, `response` (a tab-separated human table), `usage` and
// per-group/bucket `description` on top of the §2.5 sample — agy self-updates often (R7).
const REAL_1_5_27 = {
  conversation_id: '',
  status: 'SUCCESS',
  response:
    'Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-14T01:50:33Z\n' +
    'Gemini Models\tFive Hour Limit Remaining\t100%\t2026-12-10T11:48:00Z\n',
  duration_seconds: 0,
  num_turns: 0,
  usage: { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 },
  command: {
    name: 'usage',
    data: {
      description: 'Within each group, models share a weekly limit and a 5-hour limit.',
      groups: [
        {
          name: 'Gemini Models',
          description: 'Models within this group: Gemini 4 Hydrogen',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              description: 'You have used some of your weekly limit, it will fully refresh in 3 days, 19 hours.',
              window: 'weekly',
              remaining_fraction: 0.9769557118415833,
              reset_time: '2026-12-14T01:50:33Z',
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 1,
              reset_time: '2026-12-10T11:48:00Z',
            },
          ],
        },
      ],
    },
  },
}

test('the real 1.5.27 payload (status/response/description) still parses to two buckets', () => {
  const result = parseUsageJson(REAL_1_5_27, { now: fixedNow })
  assert.equal(result.health, 'ok')
  assert.equal(result.buckets.length, 2)
  assert.equal(result.buckets[0].remainingFraction, 0.9769557118415833)
  assert.equal(result.buckets[0].group, 'Gemini Models')
  assert.equal(result.buckets[1].remainingFraction, 1)
  // The human table says 98%/100% and must agree with the fractions we serve.
  assert.equal(Math.round(result.buckets[0].remainingFraction * 100), 98)
  assert.equal(Math.round(result.buckets[1].remainingFraction * 100), 100)
})

test('a refusal carried in status/response is unauth, not a generic shape error', () => {
  // 1.5.27 does not use `error`/`message` for this: it answers `status: ERROR` and
  // puts the human sentence in `response`. Classifying it as `missing_groups` would
  // tell the user to retry when the fix is to sign in.
  const signedOut = {
    conversation_id: '',
    status: 'ERROR',
    response: 'Authentication required. Please sign in to continue.\n',
    command: { name: 'usage', data: {} },
  }
  const result = parseUsageJson(signedOut, { now: fixedNow })
  assert.equal(result.health, 'unauth')
  assert.equal(result.buckets.length, 0)
  assert.equal(result.error.code, 'auth_required')
  assert.ok(result.error.excerpt.includes('Please sign in'))

  const ineligible = {
    status: 'ERROR',
    response: 'Eligibility check failed: Your current account is not eligible for Antigravity.',
    command: { name: 'usage' },
  }
  assert.equal(parseUsageJson(ineligible, { now: fixedNow }).health, 'unauth')
})

test('a non-auth command failure is error with its status, and still no buckets', () => {
  const result = parseUsageJson(
    { status: 'ERROR', response: 'quota service unavailable (503)', command: { name: 'usage' } },
    { now: fixedNow },
  )
  assert.equal(result.health, 'error')
  assert.equal(result.buckets.length, 0)
  assert.equal(result.error.code, 'command_failed')
  assert.equal(result.error.status, 'ERROR')
  assert.ok(result.error.excerpt.includes('quota service unavailable'))
})

test('a non-auth failure is error, and long/garbage output stays out of the result', () => {
  const noisy = `\u001b[31mboom\u001b[0m\n${'stack line '.repeat(400)}`
  const result = parseUsageJson(noisy, { now: fixedNow })
  assert.equal(result.health, 'error')
  assert.equal(result.buckets.length, 0)
  assert.ok(result.error.excerpt.length <= 320)
  assert.ok(!result.error.excerpt.includes('\u001b'))
})

test('credential-shaped strings are scrubbed from the error excerpt', () => {
  const text = 'request failed for Bearer ya29.AAAAA_SECRET_TOKEN_1234567890 and AIzaSyABCDEFGHIJKLMNOPQRSTUV'
  const result = parseUsageJson(text, { now: fixedNow })
  assert.notEqual(result.health, 'ok')
  assert.ok(!result.error.excerpt.includes('ya29.AAAAA_SECRET_TOKEN_1234567890'))
  assert.ok(!result.error.excerpt.includes('AIzaSyABCDEFGHIJKLMNOPQRSTUV'))
  assert.ok(result.error.excerpt.includes('request failed'))
})

test('parseUsageJson is total: never throws on hostile input', () => {
  const hostile = [Symbol('s'), () => {}, new Map(), { command: 1 }, { command: { data: { groups: 'x' } } }]
  for (const input of hostile) {
    const result = parseUsageJson(input, { now: fixedNow })
    assert.ok(['ok', 'unauth', 'error'].includes(result.health))
    assert.ok(Array.isArray(result.buckets))
  }
})

// ---------------------------------------------------------------------------
// Probe wrapper: TTL, single-flight, failure cooldown
// ---------------------------------------------------------------------------

function fakeClock(start = 0) {
  let value = start
  return {
    now: () => value,
    advance(ms) {
      value += ms
    },
  }
}

test('the probe caches a successful sample for the TTL and refetches after it', async () => {
  const clock = fakeClock()
  let calls = 0
  const probe = createQuotaProbe({
    now: clock.now,
    run: async () => {
      calls += 1
      return USAGE_JSON
    },
  })

  const first = await probe.get()
  assert.equal(first.health, 'ok')
  assert.equal(first.cached, false)
  assert.equal(calls, 1)

  assert.equal(QUOTA_CACHE_TTL_MS, 300000)
  clock.advance(QUOTA_CACHE_TTL_MS - 1)
  const hit = await probe.get()
  assert.equal(hit.cached, true)
  assert.equal(hit.buckets.length, 2)
  assert.equal(calls, 1)

  clock.advance(2)
  const refetched = await probe.get()
  assert.equal(refetched.cached, false)
  assert.equal(calls, 2)
})

test('concurrent callers share one single-flight probe', async () => {
  let calls = 0
  const probe = createQuotaProbe({
    run: async () => {
      calls += 1
      await new Promise((resolve) => setTimeout(resolve, 10))
      return USAGE_JSON
    },
  })

  const results = await Promise.all([probe.get(), probe.get(), probe.get()])
  assert.equal(calls, 1)
  for (const result of results) {
    assert.equal(result.health, 'ok')
    assert.equal(result.buckets.length, 2)
  }
})

test('a failed probe degrades without zeros and without a retry storm', async () => {
  const clock = fakeClock()
  let calls = 0
  const probe = createQuotaProbe({
    now: clock.now,
    run: async () => {
      calls += 1
      throw new Error('spawn agy ENOENT: agy not found on PATH')
    },
  })

  const first = await probe.get()
  assert.equal(first.health, 'error')
  assert.equal(first.buckets.length, 0, 'failure must not fabricate a 0% bucket')
  assert.equal(calls, 1)

  const second = await probe.get()
  assert.equal(second.health, 'error')
  assert.equal(second.buckets.length, 0)
  assert.equal(calls, 1, 'inside the cooldown no second spawn is attempted')
  assert.ok(second.degraded)

  clock.advance(10 * 60 * 1000)
  const third = await probe.get()
  assert.equal(calls, 2, 'after the cooldown a new attempt is allowed')
  assert.equal(third.health, 'error')
})

test('a success after a failure clears the cooldown', async () => {
  const clock = fakeClock()
  let calls = 0
  let payload = null
  const probe = createQuotaProbe({
    now: clock.now,
    run: async () => {
      calls += 1
      if (payload === null) throw new Error('transient failure')
      return payload
    },
  })

  assert.equal((await probe.get()).health, 'error')
  clock.advance(10 * 60 * 1000)
  payload = USAGE_JSON
  const recovered = await probe.get()
  assert.equal(recovered.health, 'ok')
  assert.equal(recovered.buckets.length, 2)
  assert.equal(calls, 2)

  const cached = await probe.get()
  assert.equal(cached.cached, true)
  assert.equal(calls, 2)
})

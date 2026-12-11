/**
 * Tooling A · unit tests for the run store — docs/plans/obs-contract.md §2.
 *
 * Contract points covered here:
 *  - `create/get/list` and the exact `Run` shape;
 *  - `append` never throws, stamps `seq` from 1 monotonically, and reports `gap`
 *    when the bounded ring had to drop the oldest event;
 *  - `since(afterSeq, limit)` pages and hands back the cursor to continue with;
 *  - a terminal status is immutable, `cancel` is idempotent and fires `onCancel`;
 *  - `evictFinished` bounds finished runs without touching a live one;
 *  - `dispose` leaves the store safe (still answering reads) but unusable.
 *
 * Run: `node --test tests/unit/store.test.mjs` from dsh-antigravity-subagent/.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_MAX_BYTES, DEFAULT_MAX_EVENTS, createRunStore } from '../../lib/runs/store.mjs'

/** Controllable clock so `t` / `createdAt` / `endedAt` never depend on wall time. */
function makeClock(start = 1000) {
  let value = start
  return {
    now: () => value,
    advance(ms = 1) {
      value += ms
    },
  }
}

test('create() returns the contract Run shape with status starting', () => {
  const clock = makeClock()
  const store = createRunStore({ now: clock.now })
  const { runId } = store.create({ title: 'Review the diff', mode: 'plan', model: 'gemini-4-hydrogen-high', workspace: 'E:\\ws' })

  assert.equal(typeof runId, 'string')
  assert.ok(runId.length > 0)

  const run = store.get(runId)
  assert.equal(run.runId, runId)
  assert.equal(run.acpSessionId, null)
  assert.equal(run.title, 'Review the diff')
  assert.equal(run.status, 'starting')
  assert.equal(run.mode, 'plan')
  assert.equal(run.model, 'gemini-4-hydrogen-high')
  assert.equal(run.workspace, 'E:\\ws')
  assert.equal(run.usage, null)
  assert.equal(run.lastSeq, 0)
  assert.deepEqual(run.counters, { toolCalls: 0, messages: 0, thoughts: 0 })
  assert.equal(run.createdAt, 1000)
  assert.equal(run.updatedAt, 1000)
  // Optional fields stay absent until they mean something.
  assert.equal('failure' in run, false)
  assert.equal('endedAt' in run, false)

  assert.equal(store.get('run_does_not_exist'), null)
})

test('create() accepts no options and gives version independent ids', () => {
  const store = createRunStore()
  const first = store.create()
  const second = store.create()
  assert.notEqual(first.runId, second.runId)
  assert.equal(store.get(first.runId).title, null)
  assert.equal(store.get(first.runId).workspace, null)
  assert.equal(store.get(first.runId).model, null)
})

test('list() returns newest-first summaries without internal state', () => {
  const clock = makeClock()
  const store = createRunStore({ now: clock.now })
  const a = store.create({ title: 'a' }).runId
  clock.advance(5)
  const b = store.create({ title: 'b' }).runId

  const runs = store.list()
  assert.equal(runs.length, 2)
  assert.deepEqual(runs.map((run) => run.runId), [b, a])
  assert.equal('ring' in runs[0], false, 'the event ring is never leaked in a summary')
  assert.equal('toolIds' in runs[0], false)
})

test('append stamps seq from 1 monotonically and t from the clock', () => {
  const clock = makeClock(2000)
  const store = createRunStore({ now: clock.now })
  const { runId } = store.create()

  clock.advance(1)
  const first = store.append(runId, { type: 'message', text: 'a' })
  clock.advance(1)
  const second = store.append(runId, { type: 'message', text: 'b' })

  assert.equal(first.seq, 1)
  assert.equal(second.seq, 2)
  assert.equal(store.get(runId).lastSeq, 2)

  const page = store.since(runId, 0)
  assert.deepEqual(page.events.map((event) => event.seq), [1, 2])
  assert.deepEqual(page.events.map((event) => event.t), [2001, 2002])
  assert.deepEqual(page.events.map((event) => event.text), ['a', 'b'])
})

test('append never throws: unknown runs, junk values and a disposed store', () => {
  const store = createRunStore()
  const { runId } = store.create()

  const refused = [
    store.append('run_does_not_exist', { type: 'message', text: 'x' }),
    store.append(runId, null),
    store.append(runId, undefined),
    store.append(runId, 42),
    store.append(runId, 'text'),
    store.append(runId, [1, 2]),
  ]
  for (const result of refused) {
    assert.equal(result.seq, 0, 'refused appends report seq 0')
    assert.equal(result.ok, false)
  }
  assert.equal(store.get(runId).lastSeq, 0, 'refused appends never consume a seq')

  store.dispose()
  assert.doesNotThrow(() => store.append(runId, { type: 'message', text: 'after dispose' }))
  assert.equal(store.append(runId, { type: 'message', text: 'after dispose' }).seq, 0)
})

test('a full ring returns gap on the append that dropped the oldest event', () => {
  const store = createRunStore({ maxEvents: 2 })
  const { runId } = store.create()

  assert.deepEqual(store.append(runId, { type: 'message', text: 'a' }), {
    seq: 1,
    gap: false,
    dropped: 0,
    ok: true,
  })
  assert.equal(store.append(runId, { type: 'message', text: 'b' }).gap, false)

  const overflowed = store.append(runId, { type: 'message', text: 'c' })
  assert.equal(overflowed.seq, 3, 'seq keeps climbing after eviction')
  assert.equal(overflowed.gap, true, 'this append cost the client an older event')
  assert.equal(overflowed.dropped, 1)

  const page = store.since(runId, 0)
  assert.deepEqual(page.events.map((event) => event.seq), [2, 3])
  assert.equal(page.gap, true, 'a client on seq 0 missed event 1')
  assert.equal(page.firstSeq, 2)
  assert.equal(page.dropped, 1)
})

test('since() pages with limit and returns the cursor to continue from', () => {
  const store = createRunStore()
  const { runId } = store.create()
  for (let i = 1; i <= 5; i += 1) store.append(runId, { type: 'message', text: `m${i}` })

  const first = store.since(runId, 0, 2)
  assert.deepEqual(first.events.map((event) => event.text), ['m1', 'm2'])
  assert.equal(first.lastSeq, 2, 'lastSeq is the cursor to send back as after=')
  assert.equal(first.nextAfter, 2)
  assert.equal(first.truncated, true)
  assert.equal(first.gap, false)

  const second = store.since(runId, first.lastSeq, 2)
  assert.deepEqual(second.events.map((event) => event.text), ['m3', 'm4'])
  assert.equal(second.lastSeq, 4)

  const third = store.since(runId, second.lastSeq, 2)
  assert.deepEqual(third.events.map((event) => event.text), ['m5'])
  assert.equal(third.truncated, false)
  assert.equal(third.nextAfter, 5)

  const caughtUp = store.since(runId, 5)
  assert.deepEqual(caughtUp.events, [])
  assert.equal(caughtUp.lastSeq, 5, 'a caught-up cursor stays where it is')
  assert.equal(caughtUp.gap, false)
  assert.equal(store.get(runId).lastSeq, 5, 'the run still reports its newest seq')
})

test('since() on an unknown run is empty, not an error', () => {
  const store = createRunStore()
  const page = store.since('run_nope', 3)
  assert.deepEqual(page.events, [])
  assert.equal(page.firstSeq, 0)
  assert.equal(page.lastSeq, 0)
  assert.equal(page.gap, false)
  assert.equal(page.dropped, 0)
})

test('counters follow the event stream and count one tool per callId', () => {
  const store = createRunStore()
  const { runId } = store.create()

  store.append(runId, { type: 'tool', callId: 'c1', status: 'pending' })
  store.append(runId, { type: 'tool', callId: 'c1', status: 'in_progress' })
  store.append(runId, { type: 'tool', callId: 'c1', status: 'completed' })
  store.append(runId, { type: 'tool', callId: 'c2', status: 'pending' })
  store.append(runId, { type: 'message', text: 'one' })
  store.append(runId, { type: 'message', text: 'two' })
  store.append(runId, { type: 'thought', text: 'hmm' })
  store.append(runId, { type: 'notice', code: 'available_commands', count: 3 })

  const run = store.get(runId)
  assert.equal(run.counters.toolCalls, 2, 'one row per callId, not one per frame')
  assert.equal(run.counters.messages, 2)
  assert.equal(run.counters.thoughts, 1)
})

test('usage, title, mode and sessionId are derived from normalized events', () => {
  const store = createRunStore()
  const { runId } = store.create()

  store.append(runId, { type: 'message', text: 'hi', sessionId: 'sess-1' })
  store.append(runId, { type: 'usage', used: 1200, size: 8000, fraction: 0.15 })
  store.append(runId, { type: 'meta', key: 'title', value: 'Fix the flaky test' })
  store.append(runId, { type: 'meta', key: 'mode', value: 'plan' })

  const run = store.get(runId)
  assert.equal(run.acpSessionId, 'sess-1')
  assert.deepEqual(run.usage, { used: 1200, size: 8000 })
  assert.equal(run.title, 'Fix the flaky test')
  assert.equal(run.mode, 'plan')

  // A blank title frame must not wipe a title we already showed the user.
  store.append(runId, { type: 'meta', key: 'title', value: '' })
  assert.equal(store.get(runId).title, 'Fix the flaky test')
})

test('patch() updates non-event metadata and ignores unknown fields', () => {
  const store = createRunStore()
  const { runId } = store.create()

  const patched = store.patch(runId, { acpSessionId: 'sess-9', title: 'Named later', bogus: 'nope' })
  assert.equal(patched.acpSessionId, 'sess-9')
  assert.equal(patched.title, 'Named later')
  assert.equal('bogus' in patched, false)
  assert.equal(store.patch('run_nope', { title: 'x' }), null)
})

test('setStatus refuses to overwrite a terminal status', () => {
  const clock = makeClock()
  const store = createRunStore({ now: clock.now })
  const { runId } = store.create()

  clock.advance(10)
  assert.equal(store.setStatus(runId, 'running').status, 'running')

  clock.advance(10)
  assert.equal(store.setStatus(runId, 'ended').status, 'ended')
  assert.equal(store.get(runId).endedAt, 1020, 'a terminal status stamps endedAt')

  const refused = store.setStatus(runId, 'failed', {
    failure: { stage: 'spawn', category: 'AGY_NOT_FOUND', message: 'late' },
  })
  assert.equal(refused, null, 'terminal is immutable')
  assert.equal(store.get(runId).status, 'ended')
  assert.equal('failure' in store.get(runId), false)

  assert.equal(store.setStatus(runId, 'not_a_status'), null)
  assert.equal(store.setStatus('run_nope', 'running'), null)

  // A failure recorded before the terminal status is kept.
  const second = store.create().runId
  store.setStatus(second, 'failed', {
    failure: { stage: 'handshake', category: 'handshake_timeout', message: 'no reply' },
  })
  assert.deepEqual(store.get(second).failure, {
    stage: 'handshake',
    category: 'handshake_timeout',
    message: 'no reply',
  })
})

test('cancel() is idempotent and fires onCancel exactly once', () => {
  const store = createRunStore()
  const { runId } = store.create()
  store.setStatus(runId, 'running')

  let firings = 0
  store.onCancel(runId, () => {
    firings += 1
  })

  assert.deepEqual(store.cancel(runId), { ok: true, accepted: true })
  assert.equal(store.get(runId).status, 'cancelling')
  assert.equal(firings, 1)

  assert.deepEqual(store.cancel(runId), { ok: true, accepted: false }, 'the second call is a no-op')
  assert.equal(firings, 1, 'a stuck handler is not re-run')
  assert.equal(store.get(runId).status, 'cancelling')

  store.setStatus(runId, 'cancelled')
  assert.deepEqual(store.cancel(runId), { ok: true, accepted: false }, 'a finished run is not cancellable')
  assert.equal(firings, 1)

  assert.deepEqual(store.cancel('run_nope'), { ok: false, accepted: false })
})

test('onCancel unsubscribe stops delivery and a throwing handler cannot break cancel', () => {
  const store = createRunStore()

  const first = store.create().runId
  store.setStatus(first, 'running')
  const seen = []
  const unsubscribe = store.onCancel(first, () => seen.push('a'))
  store.onCancel(first, () => {
    throw new Error('handler blew up')
  })
  store.onCancel(first, () => seen.push('b'))

  store.cancel(first)
  assert.deepEqual(seen, ['a', 'b'], 'one bad handler does not starve the others')

  const second = store.create().runId
  store.setStatus(second, 'running')
  let leaked = 0
  const off = store.onCancel(second, () => {
    leaked += 1
  })
  off()
  off() // idempotent unsubscribe
  store.cancel(second)
  assert.equal(leaked, 0)
})

test('evictFinished keeps the newest N finished runs and never an active one', () => {
  const store = createRunStore()
  const finished = []
  for (let i = 0; i < 15; i += 1) {
    const { runId } = store.create({ title: `finished-${i}` })
    store.append(runId, { type: 'message', text: `m${i}` })
    store.setStatus(runId, 'ended')
    finished.push(runId)
  }
  const { runId: live } = store.create({ title: 'live' })
  store.setStatus(live, 'running')

  const result = store.evictFinished()
  assert.equal(result.evicted.length, 3)
  assert.deepEqual(result.evicted, finished.slice(0, 3), 'the oldest finished runs go first')

  assert.equal(store.get(finished[0]), null)
  assert.equal(store.since(finished[0], 0).events.length, 0, 'evicted runs release their ring')
  assert.ok(store.get(finished[3]), 'the newest 12 stay')
  assert.ok(store.get(live), 'an active run is never evicted')
  assert.equal(store.list().length, 13)

  // Nothing to do when the finished count is already under the cap.
  assert.deepEqual(store.evictFinished().evicted, [])
  assert.deepEqual(store.evictFinished(12).evicted, [])
})

test('the default budget bounds a long run at 2000 events', () => {
  assert.equal(DEFAULT_MAX_EVENTS, 2000)
  assert.equal(DEFAULT_MAX_BYTES, 2 * 1024 * 1024)

  const store = createRunStore()
  const { runId } = store.create()
  for (let i = 0; i < 2010; i += 1) store.append(runId, { type: 'tool', callId: `c${i % 40}`, status: 'in_progress' })

  // The ring is bounded at 2000 events: 2010 appends means the first 10 were dropped.
  const full = store.since(runId, 0, 2000)
  assert.equal(full.events.length, 2000)
  assert.equal(full.firstSeq, 11)
  assert.equal(full.gap, true, 'a client from seq 0 lost the first 10')
  assert.equal(full.dropped, 10)
  assert.equal(store.get(runId).lastSeq, 2010)

  // ...and the default page is 500, so a poller must drain with the returned cursor.
  const firstPage = store.since(runId, 0)
  assert.equal(firstPage.count, 500)
  assert.equal(firstPage.truncated, true)
  assert.equal(firstPage.lastSeq, 510, 'the cursor is the last delivered seq, not the newest')
  const secondPage = store.since(runId, firstPage.lastSeq)
  assert.equal(secondPage.events[0].seq, 511)
  assert.equal(secondPage.gap, false, 'paging onward never re-reports the same gap')
})

test('dispose() is idempotent and leaves the store safe but unusable', () => {
  const store = createRunStore()
  const { runId } = store.create()
  store.append(runId, { type: 'message', text: 'a' })

  store.dispose()
  store.dispose()

  assert.equal(store.get(runId), null)
  assert.deepEqual(store.list(), [])
  assert.equal(store.since(runId, 0).events.length, 0)
  assert.deepEqual(store.cancel(runId), { ok: false, accepted: false })
  assert.deepEqual(store.evictFinished().evicted, [])
  assert.throws(() => store.create(), /disposed/)
})

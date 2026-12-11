/**
 * O-2 unit tests: bounded per-run event ring (2000 events / 2MB, drop oldest + `dropped`,
 * monotonic seq, `since(afterSeq, limit)` with gap detection).
 *
 * Acceptance ties: A-7 (30分钟长 run 内存有界 + truncated 标记), the `after=seq`
 * incremental route in O-5, and A-3 replay (a client can always rebuild tool rows from
 * seq order alone).
 *
 * Run: `node --test tests/unit/ring.test.mjs` from dsh-antigravity-subagent/.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_MAX_BYTES, DEFAULT_MAX_EVENTS, createEventRing } from '../../lib/runs/ring.mjs'

const bytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8')

test('defaults are the documented 2000 events / 2MB budget', () => {
  const stats = createEventRing().stats()
  assert.equal(stats.maxEvents, 2000)
  assert.equal(stats.maxBytes, 2 * 1024 * 1024)
  assert.equal(DEFAULT_MAX_EVENTS, 2000)
  assert.equal(DEFAULT_MAX_BYTES, 2 * 1024 * 1024)
})

test('seq starts at 1 and rises by one per event, t is stamped on arrival', () => {
  let clock = 1000
  const ring = createEventRing({ now: () => clock })
  const a = ring.append({ type: 'message', text: 'a' })
  clock = 1001
  const b = ring.append({ type: 'message', text: 'b' })
  assert.equal(a.seq, 1)
  assert.equal(a.t, 1000)
  assert.equal(b.seq, 2)
  assert.equal(b.t, 1001)
  assert.deepEqual(ring.since(0).events.map((event) => event.seq), [1, 2])
})

test('invalid appends are refused and do not consume a seq number', () => {
  const ring = createEventRing()
  for (const bad of [null, undefined, 42, 'text', [1, 2]]) {
    assert.equal(ring.append(bad), null)
  }
  assert.equal(ring.append({ type: 'message', text: 'ok' }).seq, 1)
  assert.equal(ring.stats().lastSeq, 1)
})

test('the count budget drops the oldest events and counts them', () => {
  const ring = createEventRing({ maxEvents: 3 })
  for (let i = 1; i <= 5; i += 1) ring.append({ type: 'message', text: `m${i}` })

  const stats = ring.stats()
  assert.equal(stats.count, 3)
  assert.equal(stats.dropped, 2)
  assert.equal(stats.firstSeq, 3)
  assert.equal(stats.lastSeq, 5)
  assert.deepEqual(ring.since(0).events.map((event) => event.seq), [3, 4, 5])
  assert.deepEqual(ring.since(0).events.map((event) => event.text), ['m3', 'm4', 'm5'])
})

test('the byte budget drops the oldest events and keeps the total under the cap', () => {
  const one = { type: 'message', text: 'x'.repeat(100) }
  const size = bytes({ ...one, seq: 1, t: 0 })
  const ring = createEventRing({ maxBytes: size * 3 + 8, now: () => 0 })
  for (let i = 0; i < 6; i += 1) ring.append(one)

  const stats = ring.stats()
  assert.ok(stats.bytes <= stats.maxBytes, `bytes ${stats.bytes} > maxBytes ${stats.maxBytes}`)
  assert.equal(stats.count, 3)
  assert.equal(stats.dropped, 3)
  assert.ok(stats.droppedBytes > 0)
})

test('a single event larger than the whole byte budget is retained alone', () => {
  const ring = createEventRing({ maxBytes: 64 })
  ring.append({ type: 'message', text: 'z'.repeat(4096) })
  const stats = ring.stats()
  assert.equal(stats.count, 1, 'never evict down to nothing')
  assert.equal(stats.dropped, 0)
  assert.equal(ring.since(0).events.length, 1)
})

test('seq keeps rising after eviction and after clear()', () => {
  const ring = createEventRing({ maxEvents: 2 })
  ring.append({ type: 'message', text: 'a' })
  ring.append({ type: 'message', text: 'b' })
  ring.append({ type: 'message', text: 'c' })
  assert.equal(ring.stats().firstSeq, 2)

  const added = ring.append({ type: 'message', text: 'd' })
  assert.equal(added.seq, 4)

  ring.clear()
  assert.equal(ring.stats().count, 0)
  assert.equal(ring.stats().lastSeq, 0)
  assert.equal(ring.append({ type: 'message', text: 'e' }).seq, 5)
})

test('since(afterSeq) returns only newer events in order', () => {
  const ring = createEventRing()
  for (let i = 1; i <= 5; i += 1) ring.append({ type: 'message', text: `m${i}` })

  assert.deepEqual(ring.since(3).events.map((event) => event.text), ['m4', 'm5'])
  assert.equal(ring.since(3).gap, false)
  assert.equal(ring.since(5).events.length, 0)
  assert.equal(ring.since(5).nextAfter, 5)
})

test('since(afterSeq, limit) clips the page and flags truncated', () => {
  const ring = createEventRing()
  for (let i = 1; i <= 5; i += 1) ring.append({ type: 'message', text: `m${i}` })

  const page = ring.since(0, 2)
  assert.deepEqual(page.events.map((event) => event.seq), [1, 2])
  assert.equal(page.truncated, true)
  assert.equal(page.nextAfter, 2)

  const rest = ring.since(page.nextAfter, 2)
  assert.deepEqual(rest.events.map((event) => event.seq), [3, 4])
  assert.equal(rest.truncated, true)

  const tail = ring.since(rest.nextAfter, 2)
  assert.deepEqual(tail.events.map((event) => event.seq), [5])
  assert.equal(tail.truncated, false)
})

test('a cursor older than the retained window is reported as a gap', () => {
  const ring = createEventRing({ maxEvents: 3 })
  for (let i = 1; i <= 5; i += 1) ring.append({ type: 'message', text: `m${i}` })

  const stale = ring.since(0)
  assert.equal(stale.gap, true, 'client asks from seq 0 but 1..2 were dropped')
  assert.equal(stale.firstSeq, 3)
  assert.equal(stale.dropped, 2)

  assert.equal(ring.since(2).gap, false, 'seq 2 is the last one that was dropped')
  assert.equal(ring.since(2).events[0].seq, 3)
  assert.equal(ring.since(4).gap, false)
})

test('no gap is reported when nothing was ever dropped', () => {
  const ring = createEventRing()
  ring.append({ type: 'message', text: 'a' })
  assert.equal(ring.since(0).gap, false)
  assert.equal(ring.since(0).dropped, 0)
})

test('non-numeric cursors and limits fall back to safe defaults', () => {
  const ring = createEventRing()
  for (let i = 1; i <= 3; i += 1) ring.append({ type: 'message', text: `m${i}` })

  assert.equal(ring.since(Number.NaN).events.length, 3)
  assert.equal(ring.since(-5).events.length, 3)
  assert.equal(ring.since(0, 0).events.length, 1)
  assert.equal(ring.since(0, Number.POSITIVE_INFINITY).events.length, 3)
})

test('appendAll keeps order, skips invalid entries and reports what landed', () => {
  const ring = createEventRing()
  const landed = ring.appendAll([
    { type: 'message', text: 'a' },
    null,
    { type: 'tool', callId: 'c1', status: 'pending' },
  ])
  assert.deepEqual(landed.map((event) => event.seq), [1, 2])
  assert.deepEqual(ring.since(0).events.map((event) => event.type), ['message', 'tool'])
})

test('seq and t are authoritative and cannot be spoofed by the payload', () => {
  const ring = createEventRing({ now: () => 777 })
  const record = ring.append({ seq: 999, t: 1, type: 'message', text: 'a' })
  assert.equal(record.seq, 1)
  assert.equal(record.t, 777)
})

test('30-minute style load stays bounded (synthetic 20k events)', () => {
  const ring = createEventRing()
  for (let i = 0; i < 20000; i += 1) {
    ring.append({ type: 'tool', callId: `call_${i % 40}`, status: 'in_progress', title: 'x'.repeat(40) })
  }
  const stats = ring.stats()
  assert.ok(stats.count <= 2000)
  assert.ok(stats.bytes <= 2 * 1024 * 1024)
  assert.equal(stats.dropped, 20000 - stats.count)
  assert.equal(stats.lastSeq, 20000)
})

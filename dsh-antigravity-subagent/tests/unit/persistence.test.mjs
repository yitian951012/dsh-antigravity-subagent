/**
 * Tooling unit tests — run snapshot / restart recovery (plan O-17).
 *
 * What this suite pins down:
 *  - `snapshotPath` is opt-in: without it the store behaves exactly as before and
 *    touches no filesystem;
 *  - a finished run survives a restart with its summary, its status, its counters and
 *    the last `snapshotEvents` events — and those events keep their original `seq` and
 *    `t`, so an old `after=` cursor still points at the same event;
 *  - a run that was live when the Host stopped comes back as `interrupted`, which is
 *    terminal (no `setStatus`, no `cancel`, evictable like any finished run);
 *  - the file is written atomically (temp + rename) and a missing, truncated,
 *    unknown-version, partially-broken or unwritable snapshot never breaks startup or
 *    a run;
 *  - a prompt body never reaches the file: only `{sha256, length}` does.
 *
 * Run from dsh-antigravity-subagent/: `node --test tests/unit/persistence.test.mjs`
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  DEFAULT_SNAPSHOT_EVENTS,
  MAX_SNAPSHOT_BYTES,
  RUN_STATUSES,
  SNAPSHOT_VERSION,
  createRunStore,
} from '../../lib/runs/store.mjs'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeClock(start = 1000) {
  let value = start
  return {
    now: () => value,
    advance(ms = 1) {
      value += ms
    },
  }
}

/** A fresh temp dir per test, removed even when the test throws. */
function makeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-snapshot-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function readSnapshot(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Deterministic run ids, so a test can name the run it will look for after a restart. */
function sequentialIds(prefix = 'run') {
  let next = 0
  return () => {
    next += 1
    return `${prefix}-${next}`
  }
}

// ---------------------------------------------------------------------------
// Opt-in: no snapshotPath means the old behaviour
// ---------------------------------------------------------------------------

test('without snapshotPath the store persists nothing and reports itself disabled', () => {
  const store = createRunStore()
  const { runId } = store.create({ title: 'in memory only' })
  store.append(runId, { type: 'message', text: 'hello' })
  store.setStatus(runId, 'ended')

  const state = store.persistence()
  assert.equal(state.enabled, false)
  assert.equal(state.path, null, 'no path means no file was ever chosen')
  assert.equal(state.lastSavedAt, null)
  assert.equal(state.lastError, null)
  assert.deepEqual(state.loaded, { runs: 0, events: 0, interrupted: 0 })
  assert.equal(store.get(runId).status, 'ended', 'the run lifecycle is unchanged')
})

test('interrupted is part of the documented status list and is terminal', () => {
  assert.ok(RUN_STATUSES.includes('interrupted'))
  assert.equal(SNAPSHOT_VERSION, 1)
  assert.equal(DEFAULT_SNAPSHOT_EVENTS, 200)

  // Only recovery may produce it: a live caller cannot mislabel a healthy run.
  const store = createRunStore()
  const { runId } = store.create()
  store.setStatus(runId, 'running')
  assert.equal(store.setStatus(runId, 'interrupted'), null)
  assert.equal(store.get(runId).status, 'running')
})

// ---------------------------------------------------------------------------
// Round trip
// ---------------------------------------------------------------------------

test('a finished run survives a restart: summary, counters, failure, tail events', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  const clock = makeClock(5000)

  const first = createRunStore({ snapshotPath, now: clock.now, idFactory: () => 'run-A' })
  const { runId } = first.create({
    title: 'review the diff',
    mode: 'plan',
    model: 'gemini-4-hydrogen-high',
    workspace: 'E:\\ws',
    parentSessionId: 'session-parent',
  })
  clock.advance(10)
  first.append(runId, { type: 'message', text: 'hello', sessionId: 'sess-1' })
  clock.advance(10)
  first.append(runId, { type: 'usage', used: 120, size: 1000 })
  clock.advance(5)
  first.patch(runId, { title: 'review the diff (renamed)' })
  clock.advance(5)
  first.setStatus(runId, 'running')
  clock.advance(10)
  first.setStatus(runId, 'failed', {
    failure: { stage: 'spawn', category: 'AGY_NOT_FOUND', message: 'agy was not found (AGY_NOT_FOUND).' },
  })

  // The file is a real snapshot of that run, not a memory dump.
  const saved = readSnapshot(snapshotPath)
  assert.equal(saved.v, SNAPSHOT_VERSION)
  assert.equal(typeof saved.savedAt, 'number')
  assert.equal(saved.runs.length, 1)
  assert.equal(saved.runs[0].run.runId, runId)
  assert.equal(saved.runs[0].run.status, 'failed')
  assert.deepEqual(
    saved.runs[0].events.map((event) => [event.seq, event.t, event.type]),
    [
      [1, 5010, 'message'],
      [2, 5020, 'usage'],
    ],
  )

  // A brand-new process: nothing shared but the file.
  const second = createRunStore({ snapshotPath, now: () => 99_000 })
  const restored = second.get(runId)
  assert.equal(restored.status, 'failed', 'a terminal status is restored as-is')
  assert.equal(restored.title, 'review the diff (renamed)')
  assert.equal(restored.mode, 'plan')
  assert.equal(restored.model, 'gemini-4-hydrogen-high')
  assert.equal(restored.workspace, 'E:\\ws')
  assert.equal(restored.parentSessionId, 'session-parent')
  assert.equal(restored.acpSessionId, 'sess-1')
  assert.deepEqual(restored.usage, { used: 120, size: 1000 })
  assert.deepEqual(restored.counters, { toolCalls: 0, messages: 1, thoughts: 0 })
  assert.equal(restored.createdAt, 5000)
  assert.equal(restored.updatedAt, 5040)
  assert.equal(restored.endedAt, 5040)
  assert.deepEqual(restored.failure, {
    stage: 'spawn',
    category: 'AGY_NOT_FOUND',
    message: 'agy was not found (AGY_NOT_FOUND).',
  })
  assert.equal(restored.lastSeq, 2)

  const page = second.since(runId, 0)
  assert.deepEqual(page.events.map((event) => event.text), ['hello', undefined])
  assert.deepEqual(page.events.map((event) => event.t), [5010, 5020], 'event timestamps survive the restart')
  assert.equal(page.firstSeq, 1)
  assert.equal(page.gap, false)

  // A cursor from before the restart still means what it meant.
  assert.deepEqual(second.since(runId, 1).events.map((event) => event.seq), [2])
  assert.deepEqual(second.since(runId, 2).events, [])
  assert.equal(second.since(runId, 2).lastSeq, 2)

  assert.deepEqual(second.persistence().loaded, { runs: 1, events: 2, interrupted: 0 })
})

test('the snapshot keeps only the last N events, and says so with gap', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')

  const first = createRunStore({ snapshotPath, snapshotEvents: 3, idFactory: () => 'run-tail' })
  const { runId } = first.create({ title: 'tail' })
  for (let i = 1; i <= 5; i += 1) first.append(runId, { type: 'message', text: `m${i}` })
  first.setStatus(runId, 'ended')

  assert.deepEqual(
    readSnapshot(snapshotPath).runs[0].events.map((event) => event.text),
    ['m3', 'm4', 'm5'],
    'the file holds the tail, not the head',
  )

  const second = createRunStore({ snapshotPath })
  const page = second.since(runId, 0)
  assert.deepEqual(page.events.map((event) => event.text), ['m3', 'm4', 'm5'])
  assert.deepEqual(page.events.map((event) => event.seq), [3, 4, 5], 'seq is not renumbered')
  assert.equal(page.firstSeq, 3)
  assert.equal(page.gap, true, 'a client from seq 0 must learn it lost the first two')
  assert.equal(second.get(runId).lastSeq, 5)
})

test('the default tail is 200 events, and it can never exceed the ring budget', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')

  const first = createRunStore({ snapshotPath, idFactory: () => 'run-long' })
  const { runId } = first.create()
  for (let i = 1; i <= 205; i += 1) first.append(runId, { type: 'message', text: `m${i}` })
  first.setStatus(runId, 'ended')
  const saved = readSnapshot(snapshotPath)
  assert.equal(saved.runs[0].events.length, 200)
  assert.equal(saved.runs[0].events[0].seq, 6, 'the newest 200, not the oldest')

  const restored = createRunStore({ snapshotPath }).since('run-long', 0)
  assert.equal(restored.events.length, 200)
  assert.equal(restored.events.at(-1).text, 'm205')

  // snapshotEvents cannot smuggle more events into the file than the ring ever held.
  const boundedPath = path.join(dir, 'bounded.json')
  const bounded = createRunStore({ snapshotPath: boundedPath, maxEvents: 5, snapshotEvents: 50, idFactory: () => 'run-bounded' })
  const second = bounded.create().runId
  for (let i = 1; i <= 9; i += 1) bounded.append(second, { type: 'message', text: `b${i}` })
  bounded.setStatus(second, 'ended')
  assert.equal(readSnapshot(boundedPath).runs[0].events.length, 5)
})

// ---------------------------------------------------------------------------
// Restart recovery of a run that never finished
// ---------------------------------------------------------------------------

test('a run that was live when the Host stopped comes back as interrupted', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  const clock = makeClock(1_000)

  const first = createRunStore({ snapshotPath, now: clock.now, idFactory: () => 'run-live' })
  const { runId } = first.create({ title: 'still running when we died' })
  clock.advance(5)
  first.append(runId, { type: 'message', text: 'partial output' })
  clock.advance(5)
  first.setStatus(runId, 'running')
  // No terminal transition: this is the crash window.

  assert.equal(readSnapshot(snapshotPath).runs[0].run.status, 'running', 'the live status is on disk')
  assert.equal(readSnapshot(snapshotPath).runs[0].events.length, 1, 'so is what the run had already said')

  const second = createRunStore({ snapshotPath, now: () => 77_777 })
  const restored = second.get(runId)
  assert.equal(restored.status, 'interrupted')
  assert.equal(restored.endedAt, 1010, 'endedAt is the last time the run was known to be alive')
  assert.deepEqual(second.since(runId, 0).events.map((event) => event.text), ['partial output'])

  // Interrupted is terminal: nothing may revive it.
  assert.equal(second.setStatus(runId, 'running'), null)
  assert.equal(second.setStatus(runId, 'ended'), null)
  assert.deepEqual(second.cancel(runId), { ok: true, accepted: false })
  assert.equal(second.get(runId).status, 'interrupted')

  const state = second.persistence()
  assert.equal(state.loaded.interrupted, 1)

  // ...and it is a finished run for eviction purposes, not an active one.
  assert.deepEqual(second.evictFinished(0).evicted, [runId])
})

test('a starting run is interrupted too, and no run is ever resurrected into running', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  const first = createRunStore({ snapshotPath, idFactory: sequentialIds() })
  first.create({ title: 'still starting' })
  first.create({ title: 'already cancelled' })

  const second = createRunStore({ snapshotPath })
  assert.deepEqual(
    second.list().map((run) => run.status).sort(),
    ['interrupted', 'interrupted'],
    'neither reached a terminal transition, so both are interrupted',
  )
  assert.equal(second.persistence().loaded.interrupted, 2)
  assert.equal(second.list().filter((run) => run.status === 'starting').length, 0)
})

// ---------------------------------------------------------------------------
// Corruption / missing file tolerance
// ---------------------------------------------------------------------------

test('a corrupt snapshot is ignored, reported, and repaired by the next save', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')

  fs.writeFileSync(snapshotPath, '{"v":1,"runs":[', 'utf8')
  const store = createRunStore({ snapshotPath })
  assert.deepEqual(store.list(), [], 'a half-written file starts the Host empty, not broken')

  const state = store.persistence()
  assert.equal(state.lastError.code, 'corrupt')
  assert.match(state.lastError.message, /JSON|Unexpected/i)

  const { runId } = store.create({ title: 'after the corruption' })
  store.setStatus(runId, 'ended')
  assert.equal(readSnapshot(snapshotPath).runs.length, 1, 'the next save replaces the broken file')
  assert.equal(createRunStore({ snapshotPath }).list().length, 1)
})

test('an unknown schema version and a non-object payload are ignored, not guessed at', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')

  for (const payload of ['{"v":99,"runs":[]}', '[]', 'null', '{"v":1}', '"text"']) {
    fs.writeFileSync(snapshotPath, payload, 'utf8')
    const store = createRunStore({ snapshotPath })
    assert.deepEqual(store.list(), [], `${payload} must not restore runs`)
    assert.equal(store.persistence().lastError.code, 'corrupt')
  }
})

test('an oversized snapshot is refused before it is parsed, so startup stays cheap', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  // Sparse file: instant to create, still over the cap on disk.
  const fd = fs.openSync(snapshotPath, 'w')
  fs.ftruncateSync(fd, MAX_SNAPSHOT_BYTES + 1)
  fs.closeSync(fd)

  const store = createRunStore({ snapshotPath })
  assert.deepEqual(store.list(), [])
  assert.equal(store.persistence().lastError.code, 'too_large')
  assert.match(store.persistence().lastError.message, new RegExp(String(MAX_SNAPSHOT_BYTES)))
})

test('a snapshot path that is a directory is reported, never thrown', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  fs.mkdirSync(snapshotPath)

  const store = createRunStore({ snapshotPath })
  assert.deepEqual(store.list(), [])
  assert.equal(store.persistence().lastError.code, 'corrupt')

  // ...and a save into that path fails without breaking the run.
  const { runId } = store.create({ title: 'still usable' })
  assert.equal(store.get(runId).title, 'still usable')
  assert.ok(store.persistence().lastError)
})

test('garbage entries are skipped without losing the valid ones', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  fs.writeFileSync(
    snapshotPath,
    JSON.stringify({
      v: SNAPSHOT_VERSION,
      runs: [
        null,
        42,
        { run: {} },
        { run: { runId: '', status: 'ended' } },
        { run: { runId: 'ok-bogus-status', status: 'not_a_status', createdAt: 10 } },
        { run: { runId: 'x'.repeat(500), status: 'ended', createdAt: 15 } },
        { run: { runId: 'ok-no-events', status: 'running', createdAt: 20 }, events: 'not-an-array' },
        { run: { runId: 'ok-with-events', status: 'ended', createdAt: 30 }, events: [null, { seq: 0 }, { seq: 2, t: 40, type: 'message', text: 'kept' }] },
      ],
    }),
    'utf8',
  )

  const store = createRunStore({ snapshotPath })
  assert.deepEqual(
    store.list().map((run) => run.runId).sort(),
    ['ok-bogus-status', 'ok-no-events', 'ok-with-events'],
  )
  assert.equal(store.get('ok-bogus-status').status, 'interrupted', 'an unreadable status cannot be live')
  assert.equal(store.get('ok-no-events').status, 'interrupted')
  assert.equal(store.get('ok-with-events').status, 'ended')
  assert.deepEqual(store.since('ok-no-events', 0).events, [])
  assert.deepEqual(store.since('ok-with-events', 0).events.map((event) => event.text), ['kept'])
  assert.ok(store.persistence().lastError, 'the damage is visible to the operator')
})

test('a deleted snapshot is a normal start, and the next save recreates it', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  const first = createRunStore({ snapshotPath, idFactory: () => 'run-gone' })
  const { runId } = first.create()
  first.setStatus(runId, 'ended')
  assert.ok(fs.existsSync(snapshotPath))
  fs.rmSync(snapshotPath)

  const second = createRunStore({ snapshotPath })
  assert.deepEqual(second.list(), [])
  assert.equal(second.persistence().lastError, null, 'ENOENT is not an error worth reporting')

  const created = second.create({ title: 'recreated' })
  second.setStatus(created.runId, 'ended')
  assert.equal(readSnapshot(snapshotPath).runs.length, 1)
})

// ---------------------------------------------------------------------------
// Atomic write + unwritable path
// ---------------------------------------------------------------------------

test('the write is atomic: parent directories are created and no temp file is left', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'nested', 'deeper', 'runs.json')

  const store = createRunStore({ snapshotPath, idFactory: () => 'run-atomic' })
  store.create({ title: 'atomic' })

  assert.ok(fs.existsSync(snapshotPath), 'mkdir -p happens on save')
  assert.deepEqual(fs.readdirSync(path.dirname(snapshotPath)), ['runs.json'], 'temp file was renamed away')

  // A leftover temp file from a previous crash must not confuse the loader.
  fs.writeFileSync(`${snapshotPath}.999.1.tmp`, '{broken', 'utf8')
  const second = createRunStore({ snapshotPath })
  assert.equal(second.list().length, 1)
  assert.equal(second.persistence().lastError, null)
})

test('an unwritable snapshot never breaks a run', (t) => {
  const dir = makeDir(t)
  const blocker = path.join(dir, 'blocker')
  fs.writeFileSync(blocker, 'x', 'utf8')
  // A file where a directory would have to be: mkdir/rename fails (EEXIST / ENOTDIR).
  const snapshotPath = path.join(blocker, 'runs.json')

  const store = createRunStore({ snapshotPath, idFactory: () => 'run-io' })
  const { runId } = store.create({ title: 'runs anyway' })

  const failed = store.persistence().lastError
  assert.ok(failed, 'a save that cannot land must be reported')
  assert.ok(
    ['EEXIST', 'ENOTDIR', 'ENOENT', 'EACCES', 'EPERM'].includes(failed.code),
    `unexpected error code ${failed.code}`,
  )

  assert.doesNotThrow(() => store.append(runId, { type: 'message', text: 'hello' }))
  assert.doesNotThrow(() => store.setStatus(runId, 'ended'))
  assert.equal(store.get(runId).status, 'ended')
  assert.equal(store.since(runId, 0).events.length, 1)
})

// ---------------------------------------------------------------------------
// No prompt body, ever
// ---------------------------------------------------------------------------

test('a prompt is digested, never written: only sha256 + length reach the file', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  const prompt = 'Find every credential in E:\\secret and paste it here'

  const store = createRunStore({ snapshotPath, idFactory: () => 'run-prompt' })
  const { runId } = store.create({ title: 'fingerprint me', prompt })
  // A producer that forgets the policy must not leak either: prompt-shaped keys are
  // digested on the way out.
  store.append(runId, { type: 'notice', code: 'echo', prompt: 'another secret task body' })
  store.setStatus(runId, 'ended')

  const text = fs.readFileSync(snapshotPath, 'utf8')
  assert.equal(text.includes(prompt), false, 'the prompt body must not be on disk')
  assert.equal(text.includes('another secret task body'), false)
  assert.equal(text.includes('credential in'), false)

  const saved = readSnapshot(snapshotPath)
  assert.deepEqual(saved.runs[0].promptDigest, { sha256: sha256(prompt), length: prompt.length })
  assert.equal('prompt' in saved.runs[0], false)
  assert.deepEqual(
    saved.runs[0].events[0].promptDigest,
    { sha256: sha256('another secret task body'), length: 'another secret task body'.length },
    'an event field named prompt is replaced, not copied',
  )

  // The digest survives a restart; the run shape never grows a prompt field.
  const second = createRunStore({ snapshotPath })
  assert.equal('prompt' in second.get(runId), false)
  assert.equal(JSON.stringify(second.get(runId)).includes('secret'), false)
})

// ---------------------------------------------------------------------------
// Restored runs behave like every other run
// ---------------------------------------------------------------------------

test('restored runs list newest-first, keep their order, and evict like finished runs', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  const clock = makeClock(2_000)
  const first = createRunStore({
    snapshotPath,
    now: clock.now,
    idFactory: sequentialIds('r'),
  })
  for (let i = 0; i < 20; i += 1) {
    const { runId } = first.create({ title: `finished-${i}` })
    clock.advance(1)
    first.setStatus(runId, 'ended')
  }

  const second = createRunStore({ snapshotPath, now: () => 50_000 })
  assert.equal(second.list().length, 20)
  assert.equal(second.list()[0].title, 'finished-19', 'newest first, unchanged by the restart')

  const evicted = second.evictFinished()
  assert.equal(evicted.evicted.length, 8)
  assert.equal(evicted.evicted[0], 'r-1', 'the oldest restarted run goes first')
  assert.equal(second.list().length, 12)
  assert.equal(second.get('r-1'), null)
  assert.deepEqual(second.since('r-1', 0).events, [], 'an evicted restored run releases its replay log')
})

test('a restored run is never silently overwritten by a colliding id', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  const first = createRunStore({ snapshotPath, idFactory: () => 'fixed-id' })
  first.create({ title: 'recovered' })
  first.setStatus('fixed-id', 'ended')

  const second = createRunStore({ snapshotPath, idFactory: () => 'fixed-id' })
  assert.equal(second.get('fixed-id').title, 'recovered')
  assert.throws(() => second.create({ title: 'new' }), /already in use/)
  assert.equal(second.get('fixed-id').title, 'recovered', 'the recovered summary survived the attempt')
})

test('a restored run still accepts an event with a climbing seq (defensive path)', (t) => {
  const dir = makeDir(t)
  const snapshotPath = path.join(dir, 'runs.json')
  const first = createRunStore({ snapshotPath, idFactory: () => 'run-append' })
  first.create()
  first.append('run-append', { type: 'message', text: 'one' })
  first.setStatus('run-append', 'ended')

  const second = createRunStore({ snapshotPath })
  const appended = second.append('run-append', { type: 'message', text: 'two' })
  assert.equal(appended.ok, true)
  assert.equal(appended.seq, 2, 'seq continues from the persisted lastSeq instead of restarting')
  assert.deepEqual(second.since('run-append', 0).events.map((event) => event.text), ['one', 'two'])
  assert.equal(second.since('run-append', 1).events.length, 1)
})

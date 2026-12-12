/**
 * lib/runs/store.mjs — the run registry for the Antigravity observation surface.
 *
 * Implements docs/plans/obs-contract.md §2: one place that owns "which runs exist",
 * "what is this run doing", and "what did it emit after seq N". The frontend polls
 * this through the host routes; the live runner writes into it through `append`.
 *
 * Layering (no child processes, no network, no clock reading outside `now`):
 *   ACP frame → lib/acp/normalize.mjs → **store.append** → lib/runs/ring.mjs
 * This module never parses ACP and never redacts: it stores what normalize produced,
 * and lib/redact.mjs runs at egress in the route layer (O-3).
 *
 * The one I/O this module owns is the optional snapshot (plan O-17, `snapshotPath`):
 * after every run state change it writes one JSON file — each run's summary plus the
 * last `snapshotEvents` events — atomically (temp file + rename), and reads it back on
 * construction. A run that was live when the Host died comes back as `interrupted`:
 * terminal, because the process that owned it is gone and cannot be resumed. A prompt
 * body is never part of the file: a prompt-shaped field becomes `promptDigest`
 * (`{sha256, length}`) and nothing else.
 *
 * Invariants that callers may rely on:
 *  - `append()` never throws. A bad event, an unknown run or a disposed store all
 *    return `{ seq: 0, ok: false }`; a live stream must not be broken by one frame.
 *  - `seq` starts at 1 per run and only ever climbs. Eviction never reuses a number,
 *    so a client cursor can never silently point at a different event.
 *  - The event log is bounded per run (`maxEvents` / `maxBytes`). When the bound is
 *    hit the oldest event is dropped and the append that caused it reports `gap`, so
 *    a slow poller learns it lost history instead of skipping it.
 *  - A terminal status (`ended | failed | cancelled`) is immutable: a late frame from
 *    a dying process cannot resurrect a finished run.
 *  - `cancel()` is idempotent and is the one place `onCancel` handlers fire, so the
 *    runner, the HTTP route and the UI all drive cancellation through the same door.
 *  - Persistence never breaks a run: a missing, unreadable or corrupt snapshot is
 *    ignored (and reported through `persistence()`), and a failed save only records an
 *    error. With no `snapshotPath` the store touches no filesystem at all.
 *
 * Run state is derived from the event stream where it can be (counters, usage, title,
 * mode, acpSessionId) so there is exactly one write path. `patch()` exists only for
 * state that is not an event — today that is the ACP session id.
 */

import fs from 'node:fs'
import path from 'node:path'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'

import { createEventRing, DEFAULT_MAX_BYTES, DEFAULT_MAX_EVENTS } from './ring.mjs'

export { DEFAULT_MAX_BYTES, DEFAULT_MAX_EVENTS }

/** Events per run kept in the snapshot file (the tail the panel needs after a restart). */
export const DEFAULT_SNAPSHOT_EVENTS = 200
/** Snapshot file schema version; a file from another version is ignored, never guessed at. */
export const SNAPSHOT_VERSION = 1
/** Upper bound on runs rehydrated from one file, so a huge file cannot stall startup. */
export const MAX_RESTORED_RUNS = 200
/** Refuse to parse anything larger: a corrupt file must not cost the Host its startup. */
export const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024
/** Contract-shaped ids are short; anything longer in a file is not one of ours. */
const MAX_RUN_ID_LENGTH = 200

/**
 * Every status a run may hold, in contract order, plus the recovery-only status.
 * `interrupted` is produced by loading a snapshot where a run was still live: the
 * Host stopped, so nothing can ever move that run again.
 */
export const RUN_STATUSES = Object.freeze([
  'starting',
  'running',
  'cancelling',
  'ended',
  'failed',
  'cancelled',
  'interrupted',
])

/** Contract §2 return shape of `since()` when there is no page size. */
export const DEFAULT_SINCE_LIMIT = 500

const TERMINAL_STATUSES = new Set(['ended', 'failed', 'cancelled', 'interrupted'])
const KNOWN_STATUSES = new Set(RUN_STATUSES)
const PATCHABLE_FIELDS = new Set(['acpSessionId', 'title', 'mode', 'model', 'workspace', 'usage', 'parentSessionId'])

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const nonEmptyString = (value) => (typeof value === 'string' && value.length > 0 ? value : null)
const finiteNumber = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

let idSequence = 0

function defaultIdFactory() {
  idSequence += 1
  return `run_${idSequence}_${Math.random().toString(36).slice(2, 8)}`
}

function usageOf(event) {
  const used = finiteNumber(event.used)
  const size = finiteNumber(event.size)
  if (used === null || size === null) return null
  return { used, size }
}

function failureOf(value) {
  if (!isObject(value)) return null
  const stage = nonEmptyString(value.stage) ?? 'unknown'
  const category = nonEmptyString(value.category) ?? 'unknown'
  const message = typeof value.message === 'string' ? value.message : ''
  const failure = { stage, category, message }
  if (finiteNumber(value.code) !== null) failure.code = Math.trunc(value.code)
  return failure
}

// ---------------------------------------------------------------------------
// Persistence helpers (O-17)
// ---------------------------------------------------------------------------

/** Keys that hold a task prompt; their bodies are replaced before anything is written. */
const PROMPT_KEYS = new Set(['prompt', 'promptText', 'prompt_text', 'promptContent'])
/** Depth bound so a hostile/cyclic event cannot make a save walk forever. */
const MAX_SCRUB_DEPTH = 6

/** `{sha256, length}` — enough to correlate a run, useless as a transcript. */
function digestOf(text) {
  const value = typeof text === 'string' ? text : ''
  return { sha256: createHash('sha256').update(value, 'utf8').digest('hex'), length: value.length }
}

function counterValue(value) {
  const number = finiteNumber(value)
  return number !== null && number > 0 ? Math.trunc(number) : 0
}

/**
 * Deep copy of a persisted value that can never carry a prompt body. A string under a
 * prompt-shaped key becomes `promptDigest`; everything else is copied as-is (message
 * text is legitimate run history and *is* persisted).
 */
function scrubForDisk(value, depth = 0) {
  if (depth > MAX_SCRUB_DEPTH) return null
  if (Array.isArray(value)) {
    const out = []
    for (const item of value) out.push(scrubForDisk(item, depth + 1))
    return out
  }
  if (!isObject(value)) return value
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    if (PROMPT_KEYS.has(key)) {
      if (typeof item === 'string') out.promptDigest = digestOf(item)
      else if (isObject(item) && typeof item.sha256 === 'string') {
        out.promptDigest = { sha256: item.sha256, length: counterValue(item.length) }
      }
      continue
    }
    out[key] = scrubForDisk(item, depth + 1)
  }
  return out
}

/** Read one persisted event back into the shape `since()` hands out. */
function restoreEvent(value, fallbackT) {
  if (!isObject(value)) return null
  const seq = finiteNumber(value.seq)
  if (seq === null || seq < 1) return null
  return { ...value, seq: Math.trunc(seq), t: finiteNumber(value.t) ?? fallbackT }
}

/**
 * Public, read-only view of a run. Callers get a copy: the store keeps the mutable
 * record (and its ring) private, so a route cannot accidentally mutate run state.
 */
function snapshot(run) {
  const copy = {
    runId: run.runId,
    acpSessionId: run.acpSessionId,
    title: run.title,
    status: run.status,
    mode: run.mode,
    model: run.model,
    workspace: run.workspace,
    usage: run.usage === null ? null : { used: run.usage.used, size: run.usage.size },
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    lastSeq: run.lastSeq,
    counters: { ...run.counters },
  }
  if (run.parentSessionId !== null) copy.parentSessionId = run.parentSessionId
  if (run.failure !== null) copy.failure = { ...run.failure }
  if (run.endedAt !== null) copy.endedAt = run.endedAt
  return copy
}

/**
 * @param {{maxEvents?:number, maxBytes?:number, now?:()=>number, idFactory?:()=>string,
 *          snapshotPath?:string, snapshotEvents?:number}} [options]
 */
export function createRunStore(options = {}) {
  const maxEvents = Number.isFinite(options.maxEvents) && options.maxEvents > 0
    ? Math.trunc(options.maxEvents)
    : DEFAULT_MAX_EVENTS
  const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0
    ? Math.trunc(options.maxBytes)
    : DEFAULT_MAX_BYTES
  const now = typeof options.now === 'function' ? options.now : Date.now
  const idFactory = typeof options.idFactory === 'function' ? options.idFactory : defaultIdFactory
  const snapshotPath = typeof options.snapshotPath === 'string' && options.snapshotPath.trim().length > 0
    ? path.resolve(options.snapshotPath.trim())
    : null
  const snapshotEvents = Number.isFinite(options.snapshotEvents) && options.snapshotEvents >= 0
    ? Math.min(Math.trunc(options.snapshotEvents), maxEvents)
    : Math.min(DEFAULT_SNAPSHOT_EVENTS, maxEvents)

  /** @type {Map<string, object>} insertion order == creation order */
  const runs = new Map()
  /** @type {Map<string, Set<Function>>} */
  const cancelHandlers = new Map()
  let disposed = false
  let lastSavedAt = null
  let snapshotError = null
  let tmpSequence = 0
  const restoredCounts = { runs: 0, events: 0, interrupted: 0 }

  // -------------------------------------------------------------------------
  // Snapshot persistence (O-17)
  // -------------------------------------------------------------------------

  function recordSnapshotError(error, kind = 'io') {
    const code = typeof error?.code === 'string' && error.code !== '' ? error.code : kind
    snapshotError = {
      code,
      message: String(error?.message ?? error).slice(0, 300),
      at: Date.now(),
    }
    return snapshotError
  }

  function snapshotPayload() {
    const entries = []
    for (const run of runs.values()) {
      let events
      if (snapshotEvents === 0) events = []
      else if (run.replay !== null) events = run.replay.slice(-snapshotEvents)
      else events = run.ring.since(0, maxEvents).events.slice(-snapshotEvents)
      const entry = { run: snapshot(run), events: events.map((event) => scrubForDisk(event)) }
      if (run.promptDigest !== null) entry.promptDigest = { ...run.promptDigest }
      entries.push(entry)
    }
    return { v: SNAPSHOT_VERSION, savedAt: now(), runs: entries }
  }

  /**
   * Write the snapshot, atomically: a sibling temp file first, then rename over the
   * target, so a crash mid-write can never leave a half-parsed file in place.
   *
   * Synchronous and best-effort on purpose: it runs at most a handful of times per run
   * (create / status / patch), and a save that silently loses a race is far cheaper
   * than one that throws into a live ACP stream.
   *
   * @returns {{ok:boolean, path:string|null, bytes?:number, error?:object|null}}
   */
  function saveSnapshot() {
    if (snapshotPath === null || disposed) return { ok: false, path: snapshotPath }
    let tmp = null
    try {
      const text = JSON.stringify(snapshotPayload())
      fs.mkdirSync(path.dirname(snapshotPath), { recursive: true })
      tmpSequence += 1
      tmp = `${snapshotPath}.${process.pid}.${tmpSequence}.tmp`
      fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(tmp, snapshotPath)
      tmp = null
      lastSavedAt = Date.now()
      snapshotError = null
      return { ok: true, path: snapshotPath, bytes: Buffer.byteLength(text, 'utf8') }
    } catch (error) {
      if (tmp !== null) {
        try {
          fs.rmSync(tmp, { force: true })
        } catch {
          /* the temp file may be the thing that failed */
        }
      }
      return { ok: false, path: snapshotPath, error: recordSnapshotError(error) }
    }
  }

  /**
   * Rehydrate one entry. Never throws and never overwrites a run created by this
   * process (two stores sharing a file must not fight over an id).
   *
   * A live run becomes `interrupted`: the Host that owned it is gone, so no code path
   * can move it again — that is what makes it safe to treat as terminal.
   *
   * Persisted events keep their `seq` and `t` (they are a replay log, not a ring
   * insert), so a panel that reloads after a restart still sees the original timeline
   * and an old `after=` cursor still points at the same event.
   */
  function restoreEntry(entry) {
    if (!isObject(entry) || !isObject(entry.run)) return false
    const source = entry.run
    const runId = nonEmptyString(source.runId)
    if (runId === null || runId.length > MAX_RUN_ID_LENGTH || runs.has(runId)) return false

    const createdAt = finiteNumber(source.createdAt) ?? now()
    const updatedAt = finiteNumber(source.updatedAt) ?? createdAt
    const storedStatus = KNOWN_STATUSES.has(source.status) ? source.status : 'interrupted'
    const wasLive = !TERMINAL_STATUSES.has(storedStatus)

    const replay = []
    if (Array.isArray(entry.events)) {
      for (const value of entry.events.slice(-maxEvents)) {
        const event = restoreEvent(value, updatedAt)
        if (event === null) continue
        if (replay.length > 0 && event.seq <= replay[replay.length - 1].seq) continue
        replay.push(event)
      }
    }

    const storedLastSeq = counterValue(source.lastSeq)
    const tailSeq = replay.length > 0 ? replay[replay.length - 1].seq : 0
    const counters = isObject(source.counters) ? source.counters : {}

    runs.set(runId, {
      runId,
      acpSessionId: nonEmptyString(source.acpSessionId),
      title: nonEmptyString(source.title),
      status: wasLive ? 'interrupted' : storedStatus,
      mode: nonEmptyString(source.mode),
      model: nonEmptyString(source.model),
      workspace: nonEmptyString(source.workspace),
      parentSessionId: nonEmptyString(source.parentSessionId),
      usage: isObject(source.usage) ? usageOf(source.usage) : null,
      createdAt,
      updatedAt,
      endedAt: finiteNumber(source.endedAt) ?? updatedAt,
      failure: failureOf(source.failure),
      lastSeq: Math.max(storedLastSeq, tailSeq),
      counters: {
        toolCalls: counterValue(counters.toolCalls),
        messages: counterValue(counters.messages),
        thoughts: counterValue(counters.thoughts),
      },
      toolIds: new Set(),
      ring: createEventRing({ maxEvents, maxBytes, now }),
      replay,
      promptDigest: isObject(entry.promptDigest) && typeof entry.promptDigest.sha256 === 'string'
        ? { sha256: entry.promptDigest.sha256.slice(0, 64), length: counterValue(entry.promptDigest.length) }
        : null,
    })

    restoredCounts.runs += 1
    restoredCounts.events += replay.length
    if (wasLive) restoredCounts.interrupted += 1
    return true
  }

  /** Read the snapshot if there is one. Every failure mode is "start empty". */
  function loadSnapshot() {
    if (snapshotPath === null) return
    let stats
    try {
      stats = fs.statSync(snapshotPath)
    } catch (error) {
      // ENOENT is the normal first start, not a problem worth reporting.
      if (error?.code !== 'ENOENT') recordSnapshotError(error)
      return
    }
    if (!stats.isFile()) {
      recordSnapshotError(new TypeError('the snapshot path is not a regular file'), 'corrupt')
      return
    }
    if (stats.size > MAX_SNAPSHOT_BYTES) {
      recordSnapshotError(
        new TypeError(`the snapshot is ${stats.size} bytes, over the ${MAX_SNAPSHOT_BYTES}-byte cap`),
        'too_large',
      )
      return
    }
    let text
    try {
      text = fs.readFileSync(snapshotPath, 'utf8')
    } catch (error) {
      recordSnapshotError(error)
      return
    }
    let payload
    try {
      payload = JSON.parse(text)
    } catch (error) {
      recordSnapshotError(error, 'corrupt')
      return
    }
    if (!isObject(payload) || payload.v !== SNAPSHOT_VERSION || !Array.isArray(payload.runs)) {
      recordSnapshotError(
        new TypeError(`snapshot is not a v${SNAPSHOT_VERSION} file with a runs[] array`),
        'corrupt',
      )
      return
    }
    let rejected = 0
    for (const entry of payload.runs.slice(0, MAX_RESTORED_RUNS)) {
      try {
        if (!restoreEntry(entry)) rejected += 1
      } catch (error) {
        // One bad run must not cost the others: keep loading, report the damage.
        rejected += 1
        recordSnapshotError(error, 'corrupt_entry')
      }
    }
    if (rejected > 0) {
      recordSnapshotError(
        new TypeError(`${rejected} snapshot entr${rejected === 1 ? 'y was' : 'ies were'} unusable and skipped`),
        'corrupt_entry',
      )
    }
  }

  /** What the host can log about the file without paying for a read. */
  function persistence() {
    return {
      enabled: snapshotPath !== null,
      path: snapshotPath,
      events: snapshotEvents,
      loaded: { ...restoredCounts },
      lastSavedAt,
      lastError: snapshotError === null ? null : { ...snapshotError },
    }
  }

  /**
   * Register a run. The caller (runner / tool) owns the lifecycle from here:
   * `starting` until it is actually talking to agy, then `running`.
   *
   * @param {{title?:string, mode?:string, model?:string, workspace?:string,
   *          parentSessionId?:string, prompt?:string}} [init] `prompt` is accepted for
   *          bookkeeping only: it is digested immediately and never retained or written.
   * @returns {{runId:string}}
   */
  function create(init = {}) {
    if (disposed) {
      throw new Error('run store is disposed. Fix: create a new store with createRunStore() before starting a run.')
    }
    // A restored run may already own the id an idFactory hands out (the default one is
    // random-suffixed, but a restart can still collide). Overwriting it would silently
    // destroy recovered history, so retry instead.
    let runId = String(idFactory())
    for (let attempt = 0; attempt < 8 && runs.has(runId); attempt += 1) runId = String(idFactory())
    if (runs.has(runId)) {
      throw new Error(
        `the run id "${runId}" is already in use. Fix: pass a unique idFactory to createRunStore(); this store never overwrites a run it recovered from a snapshot.`,
      )
    }
    const createdAt = now()
    runs.set(runId, {
      runId,
      acpSessionId: null,
      title: nonEmptyString(init.title),
      status: 'starting',
      mode: nonEmptyString(init.mode),
      model: nonEmptyString(init.model),
      workspace: nonEmptyString(init.workspace),
      parentSessionId: nonEmptyString(init.parentSessionId),
      usage: null,
      createdAt,
      updatedAt: createdAt,
      endedAt: null,
      failure: null,
      lastSeq: 0,
      counters: { toolCalls: 0, messages: 0, thoughts: 0 },
      // Distinct tool call ids: ACP sends several frames per call (pending →
      // in_progress → completed) and the counter must be "rows", not "frames".
      toolIds: new Set(),
      ring: createEventRing({ maxEvents, maxBytes, now }),
      // Restored runs page their persisted events; a fresh run uses the ring.
      replay: null,
      // The prompt body itself is never kept: only its fingerprint.
      promptDigest: typeof init.prompt === 'string' && init.prompt.length > 0 ? digestOf(init.prompt) : null,
    })
    // Written on creation so a run killed by a Host crash is still visible next start.
    saveSnapshot()
    return { runId }
  }

  function get(runId) {
    const run = runs.get(runId)
    return run === undefined ? null : snapshot(run)
  }

  /**
   * Summaries for the run list / tabs. Newest first: the panel opens on what just
   * happened, and a host that wants chronological order can reverse it.
   */
  function list() {
    const summaries = []
    for (const run of runs.values()) summaries.push(snapshot(run))
    summaries.reverse()
    return summaries
  }

  /**
   * Record run state that is not carried by an event. Today: the ACP session id,
   * which `session/new` returns before the first `session/update`.
   *
   * @returns {object|null} the updated snapshot, or null when the run is unknown
   */
  function patch(runId, fields) {
    const run = runs.get(runId)
    if (run === undefined || !isObject(fields)) return null
    let changed = false
    for (const [key, value] of Object.entries(fields)) {
      if (!PATCHABLE_FIELDS.has(key) || value === undefined) continue
      if (key === 'usage') {
        const usage = isObject(value) ? usageOf(value) : null
        if (usage !== null) {
          run.usage = usage
          changed = true
        }
        continue
      }
      const text = key === 'parentSessionId' ? (typeof value === 'string' || value === null ? value : undefined) : nonEmptyString(value)
      if (text === undefined) continue
      run[key] = text
      changed = true
    }
    if (changed) {
      run.updatedAt = now()
      saveSnapshot()
    }
    return snapshot(run)
  }

  /** Fold one normalized event into the run's derived state (counters/usage/title/mode). */
  function derive(run, event) {
    const sessionId = nonEmptyString(event.sessionId)
    if (sessionId !== null) run.acpSessionId = sessionId

    switch (event.type) {
      case 'tool': {
        const callId = nonEmptyString(event.callId)
        if (callId !== null && !run.toolIds.has(callId)) {
          run.toolIds.add(callId)
          run.counters.toolCalls += 1
        }
        return
      }
      case 'message':
        run.counters.messages += 1
        return
      case 'thought':
        run.counters.thoughts += 1
        return
      case 'usage': {
        const usage = usageOf(event)
        if (usage !== null) run.usage = usage
        return
      }
      case 'meta': {
        if (event.key === 'title') {
          // normalize emits `value: ''` for a frame without a title; a blank must not
          // wipe a title the user is already looking at.
          const title = nonEmptyString(event.value)
          if (title !== null) run.title = title
          return
        }
        if (event.key === 'mode') {
          const mode = nonEmptyString(event.value)
          if (mode !== null) run.mode = mode
          return
        }
        return
      }
      default:
        // `notice` and anything a future normalize adds carry no run state.
        return
    }
  }

  /**
   * Append one normalized event.
   *
   * Never throws: a live ACP stream must not be broken by one malformed frame.
   * `seq === 0` means nothing was stored. `gap` is true when this append forced the
   * bounded ring to evict an older event, i.e. "a client that has not polled since
   * the previous seq has now missed history".
   *
   * @param {string} runId
   * @param {object} event an event produced by lib/acp/normalize.mjs
   * @returns {{seq:number, gap:boolean, dropped:number, ok:boolean}}
   */
  function append(runId, event) {
    const run = runs.get(runId)
    if (run === undefined) return { seq: 0, gap: false, dropped: 0, ok: false }

    // A restored run pages its persisted tail instead of the ring, so `seq` keeps
    // climbing from the persisted value rather than restarting at 1.
    if (run.replay !== null) {
      if (!isObject(event)) return { seq: 0, gap: false, dropped: 0, ok: false }
      const seq = Math.max(0, run.lastSeq) + 1
      const record = { ...event, seq, t: now() }
      run.replay.push(record)
      if (run.replay.length > maxEvents) run.replay.splice(0, run.replay.length - maxEvents)
      run.lastSeq = seq
      run.updatedAt = record.t
      derive(run, record)
      return { seq, gap: false, dropped: 0, ok: true }
    }

    const droppedBefore = run.ring.stats().dropped
    let record
    try {
      record = run.ring.append(event)
    } catch {
      // The ring is defensive already; this is the last line of defence for a stream.
      return { seq: 0, gap: false, dropped: 0, ok: false }
    }
    if (record === null || record === undefined) return { seq: 0, gap: false, dropped: 0, ok: false }

    run.lastSeq = record.seq
    run.updatedAt = now()
    derive(run, record)

    const dropped = run.ring.stats().dropped - droppedBefore
    return { seq: record.seq, gap: dropped > 0, dropped, ok: true }
  }

  /**
   * Page a restored run's persisted events with the same contract shape the ring
   * answers with, so routes and the SSE stream do not need to know where the log lives.
   */
  function pageReplay(run, afterSeq, limit) {
    const after = Number.isFinite(afterSeq) ? Math.max(0, Math.trunc(afterSeq)) : 0
    const cap = Number.isFinite(limit)
      ? Math.max(1, Math.min(Math.trunc(limit), maxEvents))
      : Math.min(DEFAULT_SINCE_LIMIT, maxEvents)

    const first = run.replay.length > 0 ? run.replay[0].seq : null
    const newest = run.replay.length > 0 ? run.replay[run.replay.length - 1].seq : 0
    const gap = first !== null && after + 1 < first

    const events = []
    for (const record of run.replay) {
      if (record.seq <= after) continue
      events.push(record)
      if (events.length >= cap) break
    }
    const lastReturned = events.length > 0 ? events[events.length - 1].seq : null
    return {
      events,
      gap,
      truncated: lastReturned !== null && lastReturned < newest,
      nextAfter: lastReturned ?? after,
      firstSeq: first ?? 0,
      lastSeq: newest,
      count: events.length,
      dropped: 0,
    }
  }

  /**
   * Incremental read for the poller.
   *
   * `lastSeq` is the cursor to send back as `after=` on the next poll: it is the seq
   * of the last event in this page, so a page clipped by `limit` (`truncated: true`)
   * continues exactly where it stopped. When the page is not clipped it equals the
   * run's newest seq. Use `get(runId).lastSeq` when you want "how far has the run
   * got" rather than "where should I resume".
   *
   * @param {string} runId
   * @param {number} [afterSeq] last seq the caller already has
   * @param {number} [limit] page size, default 500
   * @returns {{events:Array<object>, firstSeq:number, lastSeq:number, gap:boolean,
   *            dropped:number, truncated:boolean, nextAfter:number, count:number}}
   */
  function since(runId, afterSeq = 0, limit = DEFAULT_SINCE_LIMIT) {
    const run = runs.get(runId)
    if (run === undefined) {
      return { events: [], firstSeq: 0, lastSeq: 0, gap: false, dropped: 0, truncated: false, nextAfter: 0, count: 0 }
    }
    const page = run.replay !== null ? pageReplay(run, afterSeq, limit) : run.ring.since(afterSeq, limit)
    return {
      events: page.events,
      firstSeq: page.firstSeq,
      lastSeq: page.nextAfter,
      gap: page.gap,
      dropped: page.dropped,
      truncated: page.truncated,
      nextAfter: page.nextAfter,
      count: page.count,
    }
  }

  /**
   * Move a run to a new status.
   *
   * A terminal status is final: a late frame, a late tool update or a second cancel
   * cannot move a finished run back into `running`. Returns the snapshot, or null
   * when the run is unknown, the status is not in the contract, or the transition
   * was refused.
   *
   * @param {string} runId
   * @param {string} status one of RUN_STATUSES except `interrupted` (recovery-only)
   * @param {{failure?:{stage:string,category:string,message:string,code?:number},
   *          acpSessionId?:string, title?:string, usage?:{used:number,size:number}}} [extra]
   */
  function setStatus(runId, status, extra) {
    const run = runs.get(runId)
    if (run === undefined) return null
    if (!KNOWN_STATUSES.has(status)) return null
    // `interrupted` is produced by recovery only. A live caller claiming it would
    // mislabel a healthy run, so the door is closed here (see loadSnapshot()).
    if (status === 'interrupted') return null
    if (TERMINAL_STATUSES.has(run.status)) return null

    let changed = false
    if (run.status !== status) {
      run.status = status
      run.updatedAt = now()
      if (TERMINAL_STATUSES.has(status)) run.endedAt = now()
      changed = true
    }
    if (isObject(extra)) {
      const failure = failureOf(extra.failure)
      if (failure !== null) {
        run.failure = failure
        run.updatedAt = now()
        changed = true
      }
      const acpSessionId = nonEmptyString(extra.acpSessionId)
      if (acpSessionId !== null) run.acpSessionId = acpSessionId
      const title = nonEmptyString(extra.title)
      if (title !== null) run.title = title
      if (isObject(extra.usage)) {
        const usage = usageOf(extra.usage)
        if (usage !== null) run.usage = usage
      }
    }
    // The terminal transition is the one the panel must be able to read after a Host
    // restart, so the snapshot is written here and not on a timer.
    if (changed) saveSnapshot()
    return snapshot(run)
  }

  /**
   * Ask a run to stop. Idempotent by design: the UI button, an agent bug and a
   * timeout can all fire at the same time and must produce exactly one cancellation.
   *
   * `ok`       — the run exists and the request was valid.
   * `accepted` — this call is the one that started the cancellation.
   *
   * @returns {{ok:boolean, accepted:boolean}}
   */
  function cancel(runId) {
    const run = runs.get(runId)
    if (run === undefined) return { ok: false, accepted: false }
    // A finished run has nothing left to cancel; a run already cancelling has already
    // notified its handlers, and re-firing would double-send `session/cancel`.
    if (TERMINAL_STATUSES.has(run.status) || run.status === 'cancelling') return { ok: true, accepted: false }

    run.status = 'cancelling'
    run.updatedAt = now()
    // Fire synchronously so the caller (runner.cancel) has already sent the ACP
    // cancel by the time it returns. A throwing handler must not starve the others.
    const handlers = cancelHandlers.get(runId)
    if (handlers !== undefined) {
      for (const handler of [...handlers]) {
        try {
          handler(runId)
        } catch {
          /* the runner owns the consequences of its own cancel logic */
        }
      }
    }
    return { ok: true, accepted: true }
  }

  /**
   * Subscribe to cancellation for one run.
   * @returns {() => void} unsubscribe (idempotent)
   */
  function onCancel(runId, handler) {
    if (typeof handler !== 'function') return () => {}
    let handlers = cancelHandlers.get(runId)
    if (handlers === undefined) {
      handlers = new Set()
      cancelHandlers.set(runId, handlers)
    }
    handlers.add(handler)
    return function unsubscribe() {
      handlers.delete(handler)
      if (handlers.size === 0 && cancelHandlers.get(runId) === handlers) cancelHandlers.delete(runId)
    }
  }

  /**
   * Drop the oldest finished runs beyond `keep`. Active runs are never touched: the
   * panel may still be polling them, and the runner still holds their id.
   *
   * @param {number} [keep] how many finished runs to keep (default 12)
   * @returns {{evicted:string[], kept:number}}
   */
  function evictFinished(keep = 12) {
    const limit = Number.isFinite(keep) && keep >= 0 ? Math.trunc(keep) : 12
    const finished = []
    let index = 0
    for (const run of runs.values()) {
      if (TERMINAL_STATUSES.has(run.status)) finished.push({ run, index })
      index += 1
    }
    if (finished.length <= limit) return { evicted: [], kept: finished.length }

    // Oldest first: by end time, then by creation order for runs that ended in the
    // same millisecond (which is the normal case in a test or a fast burst).
    finished.sort((left, right) => {
      const leftAt = left.run.endedAt ?? left.run.updatedAt
      const rightAt = right.run.endedAt ?? right.run.updatedAt
      if (leftAt !== rightAt) return leftAt - rightAt
      return left.index - right.index
    })

    const evicted = []
    for (const entry of finished.slice(0, finished.length - limit)) {
      const runId = entry.run.runId
      runs.delete(runId)
      cancelHandlers.delete(runId)
      entry.run.ring.clear()
      entry.run.replay = null
      evicted.push(runId)
    }
    return { evicted, kept: limit }
  }

  /**
   * Release everything. Reads stay safe afterwards (they answer empty) but `create`
   * refuses: a host that disposes the store must not start a run it cannot observe.
   *
   * The snapshot is deliberately *not* rewritten here: the last state on disk is what
   * a restart should recover, and an empty store would erase it.
   */
  function dispose() {
    if (disposed) return
    disposed = true
    for (const run of runs.values()) {
      run.ring.clear()
      run.replay = null
    }
    runs.clear()
    cancelHandlers.clear()
  }

  // Recover before anyone can observe the store: `get()`/`list()` are answered from
  // the file, and a live run is already `interrupted` by the time the host sees it.
  loadSnapshot()

  return {
    create,
    get,
    list,
    patch,
    append,
    since,
    setStatus,
    cancel,
    onCancel,
    evictFinished,
    dispose,
    persistence,
    maxEvents,
    maxBytes,
    snapshotPath,
    snapshotEvents,
  }
}

/**
 * lib/runs/store.mjs — the run registry for the Antigravity observation surface.
 *
 * Implements docs/plans/obs-contract.md §2: one place that owns "which runs exist",
 * "what is this run doing", and "what did it emit after seq N". The frontend polls
 * this through the host routes; the live runner writes into it through `append`.
 *
 * Layering (no I/O, no child processes, no clock reading outside `now`):
 *   ACP frame → lib/acp/normalize.mjs → **store.append** → lib/runs/ring.mjs
 * This module never parses ACP and never redacts: it stores what normalize produced,
 * and lib/redact.mjs runs at egress in the route layer (O-3).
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
 *
 * Run state is derived from the event stream where it can be (counters, usage, title,
 * mode, acpSessionId) so there is exactly one write path. `patch()` exists only for
 * state that is not an event — today that is the ACP session id.
 */

import { createEventRing, DEFAULT_MAX_BYTES, DEFAULT_MAX_EVENTS } from './ring.mjs'

export { DEFAULT_MAX_BYTES, DEFAULT_MAX_EVENTS }

/** Every status a run may hold, in contract order. */
export const RUN_STATUSES = Object.freeze(['starting', 'running', 'cancelling', 'ended', 'failed', 'cancelled'])

/** Contract §2 return shape of `since()` when there is no page size. */
export const DEFAULT_SINCE_LIMIT = 500

const TERMINAL_STATUSES = new Set(['ended', 'failed', 'cancelled'])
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
 * @param {{maxEvents?:number, maxBytes?:number, now?:()=>number, idFactory?:()=>string}} [options]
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

  /** @type {Map<string, object>} insertion order == creation order */
  const runs = new Map()
  /** @type {Map<string, Set<Function>>} */
  const cancelHandlers = new Map()
  let disposed = false

  /**
   * Register a run. The caller (runner / tool) owns the lifecycle from here:
   * `starting` until it is actually talking to agy, then `running`.
   *
   * @param {{title?:string, mode?:string, model?:string, workspace?:string, parentSessionId?:string}} [init]
   * @returns {{runId:string}}
   */
  function create(init = {}) {
    if (disposed) {
      throw new Error('run store is disposed. Fix: create a new store with createRunStore() before starting a run.')
    }
    const runId = String(idFactory())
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
    })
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
    if (changed) run.updatedAt = now()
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
    const page = run.ring.since(afterSeq, limit)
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
   * @param {string} status one of RUN_STATUSES
   * @param {{failure?:{stage:string,category:string,message:string,code?:number},
   *          acpSessionId?:string, title?:string, usage?:{used:number,size:number}}} [extra]
   */
  function setStatus(runId, status, extra) {
    const run = runs.get(runId)
    if (run === undefined) return null
    if (!KNOWN_STATUSES.has(status)) return null
    if (TERMINAL_STATUSES.has(run.status)) return null

    if (run.status !== status) {
      run.status = status
      run.updatedAt = now()
      if (TERMINAL_STATUSES.has(status)) run.endedAt = now()
    }
    if (isObject(extra)) {
      const failure = failureOf(extra.failure)
      if (failure !== null) {
        run.failure = failure
        run.updatedAt = now()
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
      evicted.push(runId)
    }
    return { evicted, kept: limit }
  }

  /**
   * Release everything. Reads stay safe afterwards (they answer empty) but `create`
   * refuses: a host that disposes the store must not start a run it cannot observe.
   */
  function dispose() {
    if (disposed) return
    disposed = true
    for (const run of runs.values()) run.ring.clear()
    runs.clear()
    cancelHandlers.clear()
  }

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
    maxEvents,
    maxBytes,
  }
}

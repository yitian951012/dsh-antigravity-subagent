/**
 * lib/runs/ring.mjs — bounded per-run event log (plan O-2, acceptance A-7 / O-5).
 *
 * One ring per run. It answers two questions the panel actually asks:
 *   1. "what did this run emit after seq N?" → `since(afterSeq, limit)`
 *   2. "was I too slow and lost history?"   → `gap` / `dropped` / `truncated`
 *
 * Invariants:
 *  - `seq` starts at 1 and is strictly monotonic for the ring's lifetime. Eviction
 *    and `clear()` never reuse a number, so a client cursor can never silently point
 *    at a different event.
 *  - The ring stays inside `maxEvents` (2000) AND `maxBytes` (2MB), evicting oldest
 *    first and counting every evicted record in `dropped` / `droppedBytes`.
 *  - A single record larger than the whole byte budget is still retained (alone):
 *    dropping it would blind the client at exactly the moment something big happened.
 *  - `t` and `seq` are stamped here and are authoritative; a payload carrying its own
 *    `seq`/`t` cannot spoof them.
 *
 * Records are shared by reference for speed — treat what `since()` returns as
 * read-only. `_bytes` is kept in a parallel array so the wire record stays clean.
 */

import { Buffer } from 'node:buffer'

export const DEFAULT_MAX_EVENTS = 2000
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024

const isRecordValue = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

function positiveInteger(value, fallback) {
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : fallback
}

/** Default record sizer: the same JSON the route will send, in bytes. */
export function byteSizeOf(value) {
  if (typeof value === 'string') return Buffer.byteLength(value, 'utf8')
  try {
    const text = JSON.stringify(value)
    return text === undefined ? 0 : Buffer.byteLength(text, 'utf8')
  } catch {
    return 0
  }
}

/**
 * @param {{maxEvents?:number, maxBytes?:number, now?:()=>number, sizeOf?:(record:object)=>number}} [options]
 */
export function createEventRing(options = {}) {
  const maxEvents = positiveInteger(options.maxEvents, DEFAULT_MAX_EVENTS)
  const maxBytes = positiveInteger(options.maxBytes, DEFAULT_MAX_BYTES)
  const now = typeof options.now === 'function' ? options.now : Date.now
  const sizeOf = typeof options.sizeOf === 'function' ? options.sizeOf : byteSizeOf

  /** @type {Array<object>} */
  const records = []
  /** @type {Array<number>} */
  const sizes = []
  let bytes = 0
  let nextSeq = 1
  let dropped = 0
  let droppedBytes = 0

  function dropOldest() {
    const size = sizes.shift()
    records.shift()
    bytes -= size
    dropped += 1
    droppedBytes += size
  }

  function evict() {
    while (records.length > maxEvents) dropOldest()
    while (bytes > maxBytes && records.length > 1) dropOldest()
  }

  /**
   * Append one event.
   * @returns {object|null} the stamped record, or null when the value is not a record
   */
  function append(value) {
    if (!isRecordValue(value)) return null
    const seq = nextSeq
    nextSeq += 1
    const record = { ...value, seq, t: now() }
    const size = sizeOf(record)
    records.push(record)
    sizes.push(size)
    bytes += size
    evict()
    return record
  }

  /** @returns {Array<object>} the records that landed (invalid entries are skipped) */
  function appendAll(values) {
    const landed = []
    if (!Array.isArray(values)) return landed
    for (const value of values) {
      const record = append(value)
      if (record) landed.push(record)
    }
    return landed
  }

  /**
   * Incremental read.
   * @param {number} [afterSeq] last seq the caller already has (0 = from the start)
   * @param {number} [limit] page size; clamped to the ring capacity
   * @returns {{events:Array<object>, gap:boolean, truncated:boolean, nextAfter:number,
   *            firstSeq:number, lastSeq:number, count:number, dropped:number}}
   */
  function since(afterSeq = 0, limit) {
    const after = Number.isFinite(afterSeq) ? Math.max(0, Math.trunc(afterSeq)) : 0
    const cap = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), maxEvents)) : maxEvents

    const first = records.length > 0 ? records[0].seq : null
    const last = records.length > 0 ? records[records.length - 1].seq : 0
    // A cursor is stale when the next event it wants is older than what we kept.
    const gap = first !== null && after + 1 < first

    const events = []
    for (const record of records) {
      if (record.seq <= after) continue
      events.push(record)
      if (events.length >= cap) break
    }

    const lastReturned = events.length > 0 ? events[events.length - 1].seq : null
    return {
      events,
      gap,
      truncated: lastReturned !== null && lastReturned < last,
      nextAfter: lastReturned ?? after,
      firstSeq: first ?? 0,
      lastSeq: last,
      count: events.length,
      dropped,
    }
  }

  function stats() {
    return {
      count: records.length,
      bytes,
      firstSeq: records.length > 0 ? records[0].seq : 0,
      lastSeq: records.length > 0 ? records[records.length - 1].seq : 0,
      // Last issued seq, retained or not — a cursor above it is simply "caught up".
      lastIssuedSeq: nextSeq - 1,
      dropped,
      droppedBytes,
      maxEvents,
      maxBytes,
    }
  }

  /**
   * Drop every retained event. `seq` keeps climbing and `dropped` keeps its audit
   * value, so a client holding an old cursor gets `gap: true` rather than a reset
   * it cannot detect.
   */
  function clear() {
    records.length = 0
    sizes.length = 0
    bytes = 0
  }

  return { append, appendAll, since, stats, clear, maxEvents, maxBytes }
}

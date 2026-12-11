/**
 * lib/acp/normalize.mjs — ACP `session/update` → transport event model (plan O-2).
 *
 * Three layers, no I/O, no module-level state, no hidden clock:
 *  - `normalizeUpdate(params, opts)` — pure per-frame projection: one ACP notification
 *    in, an array of `message | thought | tool | usage | meta | notice` out. Unknown
 *    `sessionUpdate` kinds become a `notice`; unknown fields are dropped, never guessed;
 *    malformed input yields `[]`. It does not throw.
 *  - `createChunkMerger()` — the one piece of streaming state a single frame cannot
 *    express: the 120ms / 2KiB text coalescer with an explicit `flush()`.
 *  - `createNormalizer()` — composes both and adds per-run tool state, so one
 *    `toolCallId` upserts one row and its status only ever moves forward.
 *
 * Wire envelope (`seq` / `t`) is stamped by the ring in lib/runs/ring.mjs, not here.
 *
 * Security: raw tool payloads are NOT part of a default event — only `rawInputKeys`,
 * byte counts and content length. Tool input may be a whole file body
 * (`write_file.rawContent`) and tool output may echo secrets, so O-3 redaction opts
 * in with `{ keepRaw: true }` and decides itself what may leave the host.
 *
 * This module is NOT an egress boundary on its own. `title` is passed through as agy
 * sent it, and for `run_command` the real capture's title *is* the command line
 * ("Start-Sleep -Seconds 120") — redaction must run before anything reaches a client.
 * Same for `name`/`kind`/`status`, which are only field-projected, not scrubbed.
 */

import { Buffer } from 'node:buffer'

/** Text coalescing window: 5 frames of a fast model still land in one bubble (O-8). */
export const DEFAULT_CHUNK_WINDOW_MS = 120
/** Hard cap per coalesced block, so one huge paste is not held back by the window. */
export const DEFAULT_MAX_CHUNK_BYTES = 2048

const TEXT_TYPES = new Set(['message', 'thought'])
const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled'])
const STATUS_RANK = { pending: 0, in_progress: 1 }
const TERMINAL_RANK = 2

/** Fields a tool frame may advance; everything else is metadata and copied when present. */
const TOOL_IDENTITY_KEYS = ['name', 'kind']
const TOOL_META_KEYS = [
  'contentBytes',
  'contentCount',
  'contentText',
  'rawInputKeys',
  'rawInputBytes',
  'rawOutputBytes',
]

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

const nonEmptyString = (value) => (typeof value === 'string' && value.length > 0 ? value : null)

const finiteNumber = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

function byteSize(text) {
  return Buffer.byteLength(text, 'utf8')
}

function jsonByteSize(value) {
  if (value === undefined || value === null) return 0
  try {
    const text = JSON.stringify(value)
    return text === undefined ? 0 : byteSize(text)
  } catch {
    return 0
  }
}

/** Deep copy of a JSON-safe payload, or `null` when it is not serialisable. */
function cloneJson(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object') return value
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return null
  }
}

/**
 * Flatten an ACP `content` value to plain text. Accepts a string, a single
 * `{type:'text',text}` block, the `{type:'content',content:{…}}` wrapper seen in
 * tool results, or an array of any of those. Anything else contributes nothing.
 */
function textOf(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    let text = ''
    for (const block of content) text += textOf(block)
    return text
  }
  if (isObject(content)) {
    if (typeof content.text === 'string') return content.text
    if (content.content !== undefined) return textOf(content.content)
  }
  return ''
}

function contentBlockCount(content) {
  if (content === undefined || content === null) return null
  if (Array.isArray(content)) return content.length
  return 1
}

function statusRank(status) {
  if (typeof status !== 'string') return -1
  if (status in STATUS_RANK) return STATUS_RANK[status]
  if (TERMINAL_STATUSES.has(status)) return TERMINAL_RANK
  return -1
}

/**
 * Split ACP notification params into `{sessionId, update}`. Also accepts a bare
 * `session/update` object, because probes and tests often hold one directly.
 */
function frameOf(params) {
  if (!isObject(params)) return null
  const sessionId = nonEmptyString(params.sessionId) ?? undefined
  const update = isObject(params.update)
    ? params.update
    : typeof params.sessionUpdate === 'string'
      ? params
      : null
  if (!update || typeof update.sessionUpdate !== 'string') return null
  return { sessionId, update }
}

/**
 * Project one ACP `session/update` notification onto transport events.
 *
 * @param {object} params notification params (`{sessionId, update}`) or a bare update
 * @param {{keepRaw?: boolean}} [options]
 * @returns {Array<object>} events; empty for malformed input, never throws
 */
export function normalizeUpdate(params, options = {}) {
  const frame = frameOf(params)
  if (!frame) return []

  const keepRaw = options.keepRaw === true
  const { sessionId, update } = frame
  const base = sessionId ? { sessionId } : undefined
  const kind = update.sessionUpdate

  switch (kind) {
    case 'agent_message_chunk':
    case 'agent_thought_chunk': {
      const text = textOf(update.content)
      if (!text) return []
      return [{ ...base, type: kind === 'agent_message_chunk' ? 'message' : 'thought', text }]
    }

    case 'usage_update': {
      const used = finiteNumber(update.used)
      const size = finiteNumber(update.size)
      // 0 used is real data; a broken/missing size is not — emit nothing rather than 0%.
      if (used === null || used < 0 || size === null || size <= 0) return []
      return [{ ...base, type: 'usage', used, size, fraction: Math.min(1, used / size) }]
    }

    case 'session_info_update':
      return [{ ...base, type: 'meta', key: 'title', value: textOf(update.title) }]

    case 'current_mode_update':
      return [{ ...base, type: 'meta', key: 'mode', value: nonEmptyString(update.currentModeId) }]

    case 'config_option_update': {
      // Shape is not pinned by the SDK version we ship against (R7): keep scalars,
      // list every key so a new option is at least visible, copy nothing nested.
      const value = {}
      const rawKeys = []
      for (const [key, item] of Object.entries(update)) {
        if (key === 'sessionUpdate') continue
        rawKeys.push(key)
        if (
          typeof item === 'string' ||
          typeof item === 'boolean' ||
          (typeof item === 'number' && Number.isFinite(item))
        ) {
          value[key] = item
        }
      }
      return [{ ...base, type: 'meta', key: 'config', value, rawKeys }]
    }

    case 'available_commands_update': {
      // Measured at ~106KB of the whole round (R8): count only, body never leaves.
      const commands = Array.isArray(update.availableCommands) ? update.availableCommands : []
      return [{ ...base, type: 'notice', code: 'available_commands', count: commands.length }]
    }

    case 'tool_call':
    case 'tool_call_update': {
      const callId = nonEmptyString(update.toolCallId) ?? nonEmptyString(update.callId)
      if (!callId) return [{ ...base, type: 'notice', code: 'tool_without_call_id' }]

      const hasContent = update.content !== undefined && update.content !== null
      const contentText = hasContent ? textOf(update.content) : ''
      const event = {
        ...base,
        type: 'tool',
        callId,
        name: nonEmptyString(update.name),
        kind: nonEmptyString(update.kind),
        title: nonEmptyString(update.title),
        status: nonEmptyString(update.status),
        contentBytes: hasContent ? byteSize(contentText) : null,
        contentCount: contentBlockCount(update.content),
      }

      if (keepRaw) {
        event.contentText = hasContent ? contentText : null
        event.raw = {
          input: cloneJson(update.rawInput),
          output: cloneJson(update.rawOutput),
          content: hasContent ? cloneJson(update.content) : null,
        }
      } else {
        event.rawInputKeys = isObject(update.rawInput) ? Object.keys(update.rawInput).slice(0, 32) : null
        event.rawInputBytes = jsonByteSize(update.rawInput)
        event.rawOutputBytes = jsonByteSize(update.rawOutput)
      }
      return [event]
    }

    default:
      // agy self-updates often and adds update kinds (R7). Surface the kind so the
      // panel can show "unsupported" instead of silently swallowing the stream.
      return [{ ...base, type: 'notice', code: 'unknown_update', updateType: kind }]
  }
}

/**
 * Text coalescer: consecutive `message` (or `thought`) chunks become one event.
 *
 * Emission rules — a held block is released when
 *  - it reaches `maxBytes` (2KiB default), or
 *  - `flush()` is called (run end, poll tick, after `isDue()`), or
 *  - a non-text event arrives (order must never invert), or
 *  - a different text type arrives (message and thought never merge).
 *
 * With an `onFlush` sink the window is timed by the merger itself; without one the
 * host owns the cadence (`isDue()` is the advisory 120ms check). The clock is
 * injectable so tests never sleep.
 */
export function createChunkMerger(options = {}) {
  const windowMs =
    Number.isFinite(options.windowMs) && options.windowMs >= 0 ? options.windowMs : DEFAULT_CHUNK_WINDOW_MS
  const maxBytes =
    Number.isFinite(options.maxBytes) && options.maxBytes > 0 ? options.maxBytes : DEFAULT_MAX_CHUNK_BYTES
  const now = typeof options.now === 'function' ? options.now : Date.now
  const onFlush = typeof options.onFlush === 'function' ? options.onFlush : null

  /** @type {null | {type:string, sessionId?:string, text:string, chunks:number, bytes:number, startedAt:number}} */
  let held = null
  let timer = null

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function take() {
    if (!held) return null
    const event = {
      ...(held.sessionId ? { sessionId: held.sessionId } : {}),
      type: held.type,
      text: held.text,
      chunks: held.chunks,
      bytes: held.bytes,
    }
    held = null
    clearTimer()
    return event
  }

  function flush() {
    const event = take()
    return event ? [event] : []
  }

  function armTimer() {
    if (!onFlush || timer !== null) return
    timer = setTimeout(() => {
      timer = null
      const events = flush()
      if (events.length > 0) onFlush(events)
    }, windowMs)
    if (typeof timer?.unref === 'function') timer.unref()
  }

  /**
   * @param {object} event a normalized event
   * @returns {Array<object>} events that are ready to append, in order
   */
  function push(event) {
    if (!isObject(event)) return []
    const type = event.type

    if (!TEXT_TYPES.has(type)) {
      const events = flush()
      events.push(event)
      return events
    }

    const text = typeof event.text === 'string' ? event.text : ''
    if (!text) return []

    const sessionId = nonEmptyString(event.sessionId) ?? undefined
    const size = byteSize(text)
    const events = []

    if (held && (held.type !== type || held.sessionId !== sessionId)) events.push(...flush())
    if (held && held.bytes + size > maxBytes) events.push(...flush())

    if (held) {
      held.text += text
      held.chunks += 1
      held.bytes += size
    } else {
      held = { type, sessionId, text, chunks: 1, bytes: size, startedAt: now() }
      armTimer()
    }

    if (held.bytes >= maxBytes) {
      const released = take()
      if (released) events.push(released)
    }
    return events
  }

  /** Advisory check for hosts that flush on their own cadence instead of a timer. */
  function isDue() {
    return held !== null && now() - held.startedAt >= windowMs
  }

  /** Introspection for the status line: never the text itself. */
  function pending() {
    if (!held) return null
    return {
      type: held.type,
      sessionId: held.sessionId ?? null,
      bytes: held.bytes,
      chunks: held.chunks,
      ageMs: Math.max(0, now() - held.startedAt),
    }
  }

  function reset() {
    clearTimer()
    held = null
  }

  return {
    push,
    flush,
    isDue,
    pending,
    reset,
    dispose: reset,
    windowMs,
    maxBytes,
  }
}

/**
 * Tool status is a one-way ratchet: ACP sends full snapshots, and agy was observed
 * regressing `in_progress → pending → in_progress` around a cancel (c2-cancel lines
 * 6-8). A terminal status is final; an unknown status never overwrites a known one.
 */
function pickStatus(previous, incoming) {
  if (!incoming) return previous ?? null
  if (!previous) return incoming
  const previousRank = statusRank(previous)
  const incomingRank = statusRank(incoming)
  if (previousRank === TERMINAL_RANK) return previous
  if (incomingRank < 0) return previous
  if (incomingRank < previousRank) return previous
  return incoming
}

function rawSignature(event) {
  return event.raw === undefined ? null : JSON.stringify(event.raw)
}

/**
 * Upsert one tool frame into `state` (a Map keyed by callId).
 * @returns {object|null} the merged snapshot when it materially changed, else null
 */
function upsertTool(state, frame) {
  const previous = state.get(frame.callId)
  if (!previous) {
    const snapshot = { ...frame }
    state.set(frame.callId, snapshot)
    return snapshot
  }

  const next = { ...previous }
  for (const key of TOOL_IDENTITY_KEYS) {
    if (frame[key]) next[key] = frame[key]
  }
  if (frame.title) next.title = frame.title
  next.status = pickStatus(previous.status, frame.status)
  for (const key of TOOL_META_KEYS) {
    if (frame[key] !== null && frame[key] !== undefined) next[key] = frame[key]
  }
  if (frame.raw !== undefined) next.raw = frame.raw

  const changed =
    next.status !== previous.status ||
    next.name !== previous.name ||
    next.kind !== previous.kind ||
    next.title !== previous.title ||
    next.contentBytes !== previous.contentBytes ||
    next.contentCount !== previous.contentCount ||
    next.contentText !== previous.contentText ||
    rawSignature(next) !== rawSignature(previous)

  if (!changed) return null
  state.set(frame.callId, next)
  return next
}

/**
 * Stateful, per-run normalizer for the streaming path.
 *
 * `normalizeUpdate()` returns only the events that are ready *now*; held text is
 * released by `flush()` (run end / poll tick) or by `onFlush` once the window
 * elapses. Order is preserved: a tool event always flushes held text first.
 */
export function createNormalizer(options = {}) {
  const merger = createChunkMerger({
    windowMs: options.chunkWindowMs,
    maxBytes: options.maxChunkBytes,
    now: options.now,
    onFlush: options.onFlush,
  })
  const keepRaw = options.keepRaw === true
  const tools = new Map()
  let lastUsageKey = null

  function normalize(params) {
    const projected = normalizeUpdate(params, { keepRaw })
    const accepted = []

    for (const event of projected) {
      if (event.type === 'tool') {
        const snapshot = upsertTool(tools, event)
        if (snapshot) accepted.push(snapshot)
        continue
      }
      if (event.type === 'usage') {
        // Repeated identical `{used,size}` frames add nothing to the timeline.
        const key = `${event.used}/${event.size}`
        if (key === lastUsageKey) continue
        lastUsageKey = key
      }
      accepted.push(event)
    }

    const ready = []
    for (const event of accepted) ready.push(...merger.push(event))
    return ready
  }

  return {
    normalizeUpdate: normalize,
    flush: merger.flush,
    isDue: merger.isDue,
    pending: merger.pending,
    toolState: (callId) => (callId ? tools.get(callId) ?? null : tools.size),
    reset() {
      merger.reset()
      tools.clear()
      lastUsageKey = null
    },
    dispose() {
      merger.dispose()
    },
  }
}

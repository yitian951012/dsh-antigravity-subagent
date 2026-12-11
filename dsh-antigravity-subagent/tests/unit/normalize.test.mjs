/**
 * O-2 unit tests: ACP `session/update` normalization + chunk coalescing.
 *
 * Fixtures are inline and copied from the real capture
 * `docs/evidence/p1c/c2-cancel/updates.ndjson` (agy 1.5.25, 2026-12-07), so these
 * tests need no `agy` binary, no auth, no network and no evidence files on disk.
 *
 * Contracts asserted here:
 *  - nine observed `sessionUpdate` kinds map onto message | thought | tool | usage |
 *    meta | notice, and nothing throws on unknown or malformed input;
 *  - `available_commands_update` keeps a count and drops its ~106KB body;
 *  - agent text is coalesced inside a 120ms window / 2KiB cap with explicit `flush()`;
 *  - tool frames upsert by `toolCallId`, and status never regresses
 *    (`in_progress` -> `pending` -> `in_progress` -> `failed` yields 2 events, ending `failed`);
 *  - raw tool payloads are dropped unless `keepRaw: true` is opted into.
 *
 * Run: `node --test tests/unit/normalize.test.mjs` from dsh-antigravity-subagent/.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createChunkMerger,
  createNormalizer,
  normalizeUpdate,
} from '../../lib/acp/normalize.mjs'

const SESSION = 'de9a1431-05ea-4e76-b6c2-077468102134'
const CALL = 'call_2433336691532034983'
const RAW_INPUT = {
  CommandLine: 'Start-Sleep -Seconds 120',
  NotificationTimeoutSeconds: 150,
  WaitMsBeforeAsync: 5000,
  toolSummary: 'Run 120 second sleep command',
}

const notify = (update) => ({ sessionId: SESSION, update })
const textUpdate = (type, text) => notify({ sessionUpdate: type, content: { type: 'text', text } })

function fakeClock(start = 0) {
  let value = start
  return {
    now: () => value,
    advance(ms) {
      value += ms
    },
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The four real tool frames of c2-cancel, in arrival order (full snapshots each). */
const TOOL_FRAMES = [
  notify({
    toolCallId: CALL,
    title: 'Start-Sleep -Seconds 120',
    name: 'run_command',
    kind: 'execute',
    status: 'in_progress',
    rawInput: RAW_INPUT,
    sessionUpdate: 'tool_call',
  }),
  notify({
    toolCallId: CALL,
    kind: 'execute',
    status: 'pending',
    title: 'Start-Sleep -Seconds 120',
    name: 'run_command',
    rawInput: RAW_INPUT,
    sessionUpdate: 'tool_call_update',
  }),
  notify({
    toolCallId: CALL,
    kind: 'execute',
    status: 'in_progress',
    title: 'Start-Sleep -Seconds 120',
    name: 'run_command',
    rawInput: RAW_INPUT,
    sessionUpdate: 'tool_call_update',
  }),
  notify({
    toolCallId: CALL,
    kind: 'execute',
    status: 'failed',
    title: 'Start-Sleep -Seconds 120',
    name: 'run_command',
    content: [{ content: { text: '', type: 'text' }, type: 'content' }],
    rawInput: RAW_INPUT,
    rawOutput: { output: '' },
    sessionUpdate: 'tool_call_update',
  }),
]

// ---------------------------------------------------------------------------
// Stateless frame projection
// ---------------------------------------------------------------------------

test('message and thought chunks map to text events carrying the session id', () => {
  const message = normalizeUpdate(textUpdate('agent_message_chunk', 'hello'))
  assert.deepEqual(message, [{ sessionId: SESSION, type: 'message', text: 'hello' }])

  const thought = normalizeUpdate(textUpdate('agent_thought_chunk', 'hmm'))
  assert.deepEqual(thought, [{ sessionId: SESSION, type: 'thought', text: 'hmm' }])
})

test('usage_update maps to a usage event with a fraction, zero used is valid', () => {
  const first = normalizeUpdate(notify({ used: 0, size: 1048576, sessionUpdate: 'usage_update' }))
  assert.equal(first.length, 1)
  assert.equal(first[0].type, 'usage')
  assert.equal(first[0].used, 0)
  assert.equal(first[0].size, 1048576)
  assert.equal(first[0].fraction, 0)

  const later = normalizeUpdate(notify({ used: 27327, size: 1048576, sessionUpdate: 'usage_update' }))
  assert.equal(later[0].used, 27327)
  assert.ok(later[0].fraction > 0.02 && later[0].fraction < 0.03)
})

test('usage_update with a non-positive or non-finite size is ignored, not zeroed', () => {
  assert.deepEqual(normalizeUpdate(notify({ used: 5, size: 0, sessionUpdate: 'usage_update' })), [])
  assert.deepEqual(normalizeUpdate(notify({ used: 5, size: 'x', sessionUpdate: 'usage_update' })), [])
  assert.deepEqual(normalizeUpdate(notify({ used: null, size: 10, sessionUpdate: 'usage_update' })), [])
})

test('session_info_update and current_mode_update map to meta events', () => {
  assert.deepEqual(
    normalizeUpdate(notify({ title: 'PowerShell Sleep And Create File', sessionUpdate: 'session_info_update' })),
    [{ sessionId: SESSION, type: 'meta', key: 'title', value: 'PowerShell Sleep And Create File' }],
  )
  assert.deepEqual(
    normalizeUpdate(notify({ currentModeId: 'accept-edits', sessionUpdate: 'current_mode_update' })),
    [{ sessionId: SESSION, type: 'meta', key: 'mode', value: 'accept-edits' }],
  )
})

test('config_option_update keeps scalar fields and never copies nested payloads raw', () => {
  const [event] = normalizeUpdate(
    notify({
      sessionUpdate: 'config_option_update',
      model: 'gemini-3-pro',
      thinkingLevel: 'high',
      nested: { large: 'x'.repeat(4096) },
    }),
  )
  assert.equal(event.type, 'meta')
  assert.equal(event.key, 'config')
  assert.equal(event.value.model, 'gemini-3-pro')
  assert.equal(event.value.thinkingLevel, 'high')
  assert.equal(event.value.nested, undefined)
  assert.ok(event.rawKeys.includes('nested'))
})

test('a 106KB available_commands_update becomes one notice with a count and no body', () => {
  const commands = Array.from({ length: 200 }, (_, i) => ({
    name: `command-${i}`,
    description: `${'SUPER_SECRET_COMMAND_BODY_'.repeat(20)}${i}`,
  }))
  const update = notify({ sessionUpdate: 'available_commands_update', availableCommands: commands })
  assert.ok(Buffer.byteLength(JSON.stringify(update), 'utf8') > 100 * 1024)

  const events = normalizeUpdate(update)
  assert.equal(events.length, 1)
  assert.equal(events[0].type, 'notice')
  assert.equal(events[0].code, 'available_commands')
  assert.equal(events[0].count, 200)

  const wire = JSON.stringify(events)
  assert.ok(wire.length < 512, `notice must stay tiny, got ${wire.length} bytes`)
  assert.ok(!wire.includes('SUPER_SECRET_COMMAND_BODY_'), 'command body must be dropped')
})

test('unknown sessionUpdate kinds and unknown fields are tolerated, never thrown', () => {
  const [event] = normalizeUpdate(notify({ sessionUpdate: 'plan_update', entries: [1, 2, 3] }))
  assert.equal(event.type, 'notice')
  assert.equal(event.code, 'unknown_update')
  assert.equal(event.updateType, 'plan_update')

  // Unknown extra fields on a known update must not leak into the event.
  const [message] = normalizeUpdate(
    notify({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'ok' },
      secretBlob: 'CANARY_FIELD_SHOULD_NOT_APPEAR',
    }),
  )
  assert.equal(message.text, 'ok')
  assert.ok(!JSON.stringify(message).includes('CANARY_FIELD_SHOULD_NOT_APPEAR'))
})

test('malformed params never throw and never emit a non-array', () => {
  const garbage = [
    undefined,
    null,
    0,
    42,
    '',
    'agent_message_chunk',
    [],
    {},
    { update: null },
    { update: 'nope' },
    { sessionId: 7, update: { sessionUpdate: 'agent_message_chunk', content: null } },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 12345 } },
    { update: { sessionUpdate: 'tool_call' } },
    { update: { sessionUpdate: 'usage_update', used: Number.NaN, size: Number.POSITIVE_INFINITY } },
  ]
  for (const input of garbage) {
    const events = normalizeUpdate(input)
    assert.ok(Array.isArray(events), `expected an array for ${JSON.stringify(input)}`)
  }
  // `{ update: { sessionUpdate: 'tool_call' } }` has no callId -> a notice, not a crash.
  assert.equal(normalizeUpdate({ update: { sessionUpdate: 'tool_call' } })[0].code, 'tool_without_call_id')
})

test('accepts a bare update object as well as ACP notification params', () => {
  const viaParams = normalizeUpdate(notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } }))
  const viaBare = normalizeUpdate({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } })
  assert.deepEqual(viaBare, [{ type: 'message', text: 'x' }])
  assert.equal(viaParams[0].text, 'x')
})

test('tool_call maps to a tool event; raw payloads are dropped by default', () => {
  const [event] = normalizeUpdate(TOOL_FRAMES[0])
  assert.equal(event.type, 'tool')
  assert.equal(event.callId, CALL)
  assert.equal(event.name, 'run_command')
  assert.equal(event.kind, 'execute')
  assert.equal(event.title, 'Start-Sleep -Seconds 120')
  assert.equal(event.status, 'in_progress')
  assert.equal(event.raw, undefined, 'rawInput must not ride along by default')
  assert.equal(event.contentText, undefined)
  assert.deepEqual(event.rawInputKeys, Object.keys(RAW_INPUT))
  assert.ok(event.rawInputBytes > 0)
})

test('keepRaw opts into the raw payloads for the redaction stage', () => {
  const [event] = normalizeUpdate(TOOL_FRAMES[3], { keepRaw: true })
  assert.equal(event.status, 'failed')
  assert.equal(event.raw.input.CommandLine, 'Start-Sleep -Seconds 120')
  assert.deepEqual(event.raw.output, { output: '' })
  assert.equal(event.contentText, '')
})

test('tool content text length is projected without the text itself', () => {
  const frame = notify({
    sessionUpdate: 'tool_call',
    toolCallId: 'call_x',
    title: 'read',
    name: 'read_file',
    kind: 'read',
    status: 'completed',
    content: [{ type: 'content', content: { type: 'text', text: 'abcdef' } }],
  })
  const [event] = normalizeUpdate(frame)
  assert.equal(event.contentBytes, 6)
  assert.equal(event.contentCount, 1)
  assert.equal(event.contentText, undefined)
})

// ---------------------------------------------------------------------------
// Chunk coalescing
// ---------------------------------------------------------------------------

test('chunks inside the 120ms window coalesce and flush() emits one event', () => {
  const clock = fakeClock()
  const merger = createChunkMerger({ now: clock.now })

  assert.deepEqual(merger.push({ type: 'message', text: 'a' }), [])
  clock.advance(40)
  assert.deepEqual(merger.push({ type: 'message', text: 'b' }), [])
  clock.advance(40)
  assert.equal(merger.isDue(), false, '80ms < 120ms window')

  const out = merger.flush()
  assert.equal(out.length, 1)
  assert.equal(out[0].text, 'ab')
  assert.equal(out[0].chunks, 2)

  assert.equal(merger.pending(), null)
  assert.deepEqual(merger.flush(), [])
  assert.equal(merger.isDue(), false)
})

test('the window expiring is observable through isDue()', () => {
  const clock = fakeClock()
  const merger = createChunkMerger({ now: clock.now })
  merger.push({ type: 'message', text: 'a' })
  clock.advance(121)
  assert.equal(merger.isDue(), true)
  assert.equal(merger.flush()[0].text, 'a')
})

test('the 2KiB cap flushes the block early and starts a new one', () => {
  const merger = createChunkMerger({ now: () => 0 })
  const first = 'a'.repeat(1500)
  const second = 'b'.repeat(900)

  assert.deepEqual(merger.push({ type: 'message', text: first }), [])
  const out = merger.push({ type: 'message', text: second })
  assert.equal(out.length, 1)
  assert.equal(out[0].text, first)
  assert.equal(out[0].chunks, 1)

  const rest = merger.flush()
  assert.equal(rest.length, 1)
  assert.equal(rest[0].text, second)
})

test('a single chunk at or above the cap is emitted immediately', () => {
  const merger = createChunkMerger({ now: () => 0 })
  const big = 'x'.repeat(2048)
  const out = merger.push({ type: 'message', text: big })
  assert.equal(out.length, 1)
  assert.equal(out[0].text, big)
  assert.equal(merger.pending(), null)
})

test('non-text events flush held text first so ordering never inverts', () => {
  const merger = createChunkMerger({ now: () => 0 })
  merger.push({ type: 'message', text: 'hello' })
  const out = merger.push({ type: 'tool', callId: 'c1', status: 'pending' })
  assert.deepEqual(out.map((event) => event.type), ['message', 'tool'])
  assert.equal(out[0].text, 'hello')
})

test('message and thought never merge together', () => {
  const merger = createChunkMerger({ now: () => 0 })
  merger.push({ type: 'message', text: 'say' })
  // A type switch releases the held message; the thought then opens its own block.
  const out = merger.push({ type: 'thought', text: 'think' })
  assert.deepEqual(out.map((event) => event.type), ['message'])
  assert.equal(out[0].text, 'say')
  assert.equal(merger.pending().type, 'thought')
  assert.deepEqual(merger.flush().map((event) => event.type), ['thought'])
})

test('onFlush fires on its own once the window elapses (real timer)', async () => {
  const flushed = []
  const merger = createChunkMerger({ windowMs: 15, onFlush: (events) => flushed.push(...events) })
  merger.push({ type: 'message', text: 'tick' })
  await sleep(80)
  assert.equal(flushed.length, 1)
  assert.equal(flushed[0].text, 'tick')
  merger.dispose()
})

// ---------------------------------------------------------------------------
// Stateful normalizer: tool upsert + status monotonicity
// ---------------------------------------------------------------------------

test('tool frames upsert by callId and status never regresses (real c2-cancel sequence)', () => {
  const normalizer = createNormalizer()
  const events = []
  for (const frame of TOOL_FRAMES) events.push(...normalizer.normalizeUpdate(frame))

  const tools = events.filter((event) => event.type === 'tool')
  assert.equal(tools.length, 2, 'two material changes, not four frames')
  assert.deepEqual(tools.map((event) => event.status), ['in_progress', 'failed'])
  assert.ok(tools.every((event) => event.callId === CALL))
  assert.equal(tools[1].title, 'Start-Sleep -Seconds 120')
  assert.deepEqual(normalizer.flush(), [])
})

test('a terminal status is final even if a later frame claims otherwise', () => {
  const normalizer = createNormalizer()
  const base = {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'call_final',
    name: 'run_command',
    title: 't',
    kind: 'execute',
  }
  normalizer.normalizeUpdate(notify({ ...base, status: 'completed' }))
  const after = normalizer.normalizeUpdate(notify({ ...base, status: 'in_progress' }))
  assert.deepEqual(after, [])
  const same = normalizer.normalizeUpdate(notify({ ...base, status: 'pending' }))
  assert.deepEqual(same, [])
})

test('an identical repeated snapshot is not re-emitted', () => {
  const normalizer = createNormalizer()
  const frame = notify({
    sessionUpdate: 'tool_call',
    toolCallId: 'call_dup',
    name: 'read_file',
    title: 'README',
    kind: 'read',
    status: 'pending',
  })
  assert.equal(normalizer.normalizeUpdate(frame).length, 1)
  assert.deepEqual(normalizer.normalizeUpdate(frame), [])
  assert.deepEqual(normalizer.normalizeUpdate(frame), [])
})

test('a late tool_call_update creates the row instead of being dropped', () => {
  const normalizer = createNormalizer()
  const out = normalizer.normalizeUpdate(
    notify({ sessionUpdate: 'tool_call_update', toolCallId: 'call_late', status: 'completed', name: 'grep' }),
  )
  assert.equal(out.length, 1)
  assert.equal(out[0].callId, 'call_late')
  assert.equal(out[0].status, 'completed')
})

test('identical usage frames are deduplicated, changed ones pass through', () => {
  const normalizer = createNormalizer()
  const zero = notify({ used: 0, size: 1048576, sessionUpdate: 'usage_update' })
  const grown = notify({ used: 27327, size: 1048576, sessionUpdate: 'usage_update' })

  assert.equal(normalizer.normalizeUpdate(zero).length, 1)
  assert.deepEqual(normalizer.normalizeUpdate(zero), [])
  const out = normalizer.normalizeUpdate(grown)
  assert.equal(out.length, 1)
  assert.equal(out[0].used, 27327)
})

test('text is held until flush(), and a following tool flushes it in order', () => {
  const normalizer = createNormalizer()
  assert.deepEqual(normalizer.normalizeUpdate(textUpdate('agent_message_chunk', 'part ')), [])
  assert.deepEqual(normalizer.normalizeUpdate(textUpdate('agent_message_chunk', 'two')), [])

  const out = normalizer.normalizeUpdate(TOOL_FRAMES[0])
  assert.deepEqual(out.map((event) => event.type), ['message', 'tool'])
  assert.equal(out[0].text, 'part two')
  assert.equal(out[0].chunks, 2)
  assert.deepEqual(normalizer.flush(), [])
})

test('normalizer.flush() releases trailing text at run end', () => {
  const normalizer = createNormalizer()
  normalizer.normalizeUpdate(textUpdate('agent_message_chunk', 'done.'))
  const out = normalizer.flush()
  assert.equal(out.length, 1)
  assert.equal(out[0].text, 'done.')
})

test('normalizer.reset() drops held text and tool state without throwing', () => {
  const normalizer = createNormalizer()
  normalizer.normalizeUpdate(textUpdate('agent_message_chunk', 'held'))
  normalizer.reset()
  assert.deepEqual(normalizer.flush(), [])
  assert.equal(normalizer.pending(), null)
})

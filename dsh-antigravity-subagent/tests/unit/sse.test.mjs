/**
 * Tooling unit tests — the streaming transport (plan O-13, `GET /antigravity/runs/:id/events`).
 *
 * No `agy`, no real socket, no real Host: `apply()` is handed a fake ctx whose
 * `webServer.register` captures the route, and the handler is driven with a fake
 * req/res pair. The run store is the real `lib/runs/store.mjs`, so the frames go
 * through the same `since()` paging and the same `redactNormalizedEvent` egress as
 * the polling route.
 *
 * Contracts asserted here:
 *  - `text/event-stream` + `no-store` + no `content-length`; the handler returns once
 *    the stream is primed instead of holding the request open;
 *  - every event frame carries `id: <seq>`, so EventSource reconnects with
 *    `Last-Event-ID`; `?after=` resumes too, and the header wins over the query;
 *  - a 15s comment heartbeat keeps an idle stream alive (configurable for the test);
 *    new events are pushed on the next tick;
 *  - a client that stops reading is disconnected once more than `maxPendingBytes` is
 *    queued, instead of growing the Host's memory;
 *  - closing (client hang-up, plugin unload, back-pressure) clears both timers and
 *    every listener, so a dead stream never keeps polling the store;
 *  - bad cursor → 400, unknown run → 404, non-GET → 405, all as JSON *before* any SSE
 *    header is written; gap frames make lost history explicit.
 *
 * Run from dsh-antigravity-subagent/: `node --test tests/unit/sse.test.mjs`
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { apply } from '../../index.js'
import { createRunStore } from '../../lib/runs/store.mjs'

const NOW = 1_796_600_000_000
/** Long enough that a still-open stream does not accumulate heartbeat frames by accident. */
const IDLE_HEARTBEAT_MS = 600_000

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Fake response: a real event emitter (the stream listens for close/drain/error). */
function createRes(options = {}) {
  const res = new EventEmitter()
  res.statusCode = 200
  res.headers = {}
  res.chunks = []
  res.headersSent = false
  res.writableEnded = false
  res.destroyed = false
  /** `false` mimics a socket buffer that is full: `res.write()` reports back-pressure. */
  res.accepting = options.accepting !== false
  res.setHeader = (name, value) => {
    res.headers[String(name).toLowerCase()] = value
  }
  res.writeHead = (status, headers = {}) => {
    res.statusCode = status
    res.headersSent = true
    for (const [key, value] of Object.entries(headers)) res.headers[key.toLowerCase()] = value
    return res
  }
  res.flushHeaders = () => {}
  res.write = (chunk) => {
    res.chunks.push(String(chunk))
    return res.accepting
  }
  res.end = (chunk) => {
    // JSON routes end their response with the body; a stream ends with nothing.
    if (typeof chunk === 'string') res.chunks.push(chunk)
    res.writableEnded = true
    res.emit('close')
  }
  res.destroy = () => {
    // Node drops a socket without flushing; `destroyed` (not `writableEnded`) is the
    // observable that says "this connection was taken away".
    res.destroyed = true
    res.emit('close')
  }
  res.socket = { setNoDelay() {} }
  return res
}

function createReq(target, headers = {}) {
  const req = new EventEmitter()
  req.method = 'GET'
  req.url = target
  req.headers = headers
  return req
}

/** Mirrors the Host's documented match order: exact, then longest prefix. */
function matchRoute(routes, pathname) {
  const exact = routes.find((route) => route.kind === 'exact' && route.path === pathname)
  if (exact) return exact
  const prefixed = routes
    .filter(
      (route) =>
        route.kind === 'prefix' &&
        (pathname === route.path || pathname.startsWith(`${route.path}/`)),
    )
    .sort((a, b) => b.path.length - a.path.length)
  return prefixed[0] ?? null
}

function createQuotaProbe() {
  return {
    async get() {
      return { health: 'ok', buckets: [], sampledAt: NOW, cached: false, ageMs: 0 }
    },
  }
}

function createRunner() {
  return {
    async start() {
      return { runId: 'never-used', done: Promise.resolve({ status: 'ended' }) }
    },
    cancel() {
      return { ok: true }
    },
    dispose() {},
    activeCount() {
      return 0
    },
  }
}

function createHarness(options = {}) {
  const store = options.store ?? createRunStore({ now: () => NOW })
  const routes = []
  const disposers = []
  const registrations = []

  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return () => {}
    },
    tools: {
      register(tool) {
        registrations.push(tool)
        return () => {}
      },
    },
    webServer: {
      register(route) {
        assert.equal(typeof route.handler, 'function', 'route.handler must be a native (req, res) handler')
        routes.push(route)
        return () => {
          const index = routes.indexOf(route)
          if (index >= 0) routes.splice(index, 1)
        }
      },
    },
    inject(services, callback) {
      callback(ctx)
      return () => {}
    },
  }

  apply(ctx, {
    store,
    quotaProbe: createQuotaProbe(),
    runner: createRunner(),
    audit: { record() {} },
    sse: {
      heartbeatMs: IDLE_HEARTBEAT_MS,
      tickMs: 5,
      maxPendingBytes: 1024 * 1024,
      ...(options.sse ?? {}),
    },
  })

  return {
    store,
    routes,
    ctx,
    async open(target, headers = {}, resOptions = {}) {
      const { pathname } = new URL(target, 'http://dsh.invalid')
      const route = matchRoute(routes, pathname)
      assert.ok(
        route,
        `no route matched ${pathname}; registered: ${routes.map((r) => `${r.kind} ${r.path}`).join(', ')}`,
      )
      const req = createReq(target, headers)
      const res = createRes(resOptions)
      await route.handler(req, res)
      const text = () => res.chunks.join('')
      return {
        req,
        res,
        text,
        frames: () => parseFrames(text()),
        ids: () => parseFrames(text()).filter((frame) => frame.id !== null).map((frame) => frame.id),
        close() {
          if (!res.writableEnded) res.emit('close')
        },
      }
    },
    dispose() {
      for (const dispose of disposers.reverse()) {
        try {
          dispose()
        } catch {
          /* unload is best effort */
        }
      }
    },
  }
}

/**
 * Split a stream into frames. Each block is one of: a comment, a `retry` hint, a
 * control event (`event:`) or a data frame (`id:` + `data:`). Parsing the data as JSON
 * is also the assertion that no frame carries a raw newline or a broken envelope.
 */
function parseFrames(text) {
  const frames = []
  for (const block of text.split('\n\n')) {
    if (block.trim() === '') continue
    const frame = { raw: block, comment: null, id: null, event: null, data: null, retry: null }
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) frame.comment = line.slice(1).trim()
      else if (line.startsWith('id: ')) frame.id = Number(line.slice(4))
      else if (line.startsWith('event: ')) frame.event = line.slice(7)
      else if (line.startsWith('retry: ')) frame.retry = Number(line.slice(7))
      else if (line.startsWith('data: ')) frame.data = JSON.parse(line.slice(6))
      else assert.fail(`unexpected SSE line: ${JSON.stringify(line)}`)
    }
    frames.push(frame)
  }
  return frames
}

function eventUrl(runId) {
  return `/antigravity/runs/${encodeURIComponent(runId)}/events`
}

// ---------------------------------------------------------------------------
// Handshake, framing, transport headers
// ---------------------------------------------------------------------------

test('the stream answers text/event-stream from ctx.webServer and returns once primed', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const { runId } = harness.store.create({ title: 'stream me', workspace: 'E:\\ws' })
  harness.store.setStatus(runId, 'running')

  // `open()` awaits the handler: a long-lived stream that never returns would hang here.
  const stream = await harness.open(eventUrl(runId))

  assert.equal(stream.res.statusCode, 200)
  assert.match(stream.res.headers['content-type'], /^text\/event-stream/)
  assert.equal(stream.res.headers['cache-control'], 'no-store, no-transform')
  assert.equal(stream.res.headers['x-accel-buffering'], 'no')
  assert.equal(stream.res.headers.connection, 'keep-alive')
  assert.equal('content-length' in stream.res.headers, false, 'a stream has no length')
  assert.equal(stream.res.headersSent, true)

  const frames = stream.frames()
  assert.equal(frames[0].retry, 3000, 'the reconnect hint comes first')
  assert.ok(
    frames.some((frame) => frame.comment !== null && frame.comment.startsWith('connected')),
    'a connected comment frame tells a human what this socket is',
  )
  const hello = frames.find((frame) => frame.event === 'hello')
  assert.ok(hello, 'the control frame names the run and its status')
  assert.equal(hello.data.runId, runId)
  assert.equal(hello.data.status, 'running')

  // Host authentication is upstream: this route adds none of its own — no token in
  // the URL, no cookie, no WWW-Authenticate, no CORS widening.
  assert.equal('www-authenticate' in stream.res.headers, false)
  assert.equal('set-cookie' in stream.res.headers, false)
  assert.equal('access-control-allow-origin' in stream.res.headers, false)

  stream.close()
})

test('event frames carry id: <seq> and the redacted envelope only', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const { runId } = harness.store.create({ workspace: 'E:\\ws' })
  harness.store.setStatus(runId, 'running')
  harness.store.append(runId, {
    type: 'message',
    text: 'the key is AIzaSyA1234567890abcdefghijklm',
    sessionId: 'sess-1',
  })
  harness.store.append(runId, { type: 'thought', text: 'secret reasoning about credentials' })
  harness.store.append(runId, {
    type: 'tool',
    callId: 'c1',
    name: 'run_command',
    kind: 'execute',
    title: 'pwsh -Command Get-Secret -Force',
  })
  harness.store.append(runId, { type: 'usage', used: 10, size: 100 })

  const stream = await harness.open(eventUrl(runId))
  const dataFrames = stream.frames().filter((frame) => frame.id !== null)

  assert.deepEqual(
    dataFrames.map((frame) => frame.id),
    [1, 2, 3, 4],
    'one frame per event, in seq order',
  )
  assert.deepEqual(
    dataFrames.map((frame) => frame.data.seq),
    [1, 2, 3, 4],
    'the envelope repeats the seq it was labelled with',
  )

  const [message, thought, tool] = dataFrames
  assert.equal(message.data.kind, 'message')
  assert.equal(
    message.data.payload.text.includes('AIzaSyA1234567890abcdefghijklm'),
    false,
    'a credential pattern never reaches a browser, not even on the stream',
  )
  assert.match(message.data.payload.text, /\[REDACTED:google_api_key\]/)

  assert.equal(thought.data.kind, 'thought')
  assert.deepEqual(thought.data.payload, { withheld: true }, 'thoughts are withheld by default')
  assert.equal(
    thought.raw.includes('secret reasoning'),
    false,
    'the withheld thought body is nowhere in the frame',
  )

  assert.equal(tool.data.kind, 'tool')
  assert.deepEqual(tool.data.payload.command.argv0, 'pwsh')
  assert.equal(
    tool.raw.includes('Get-Secret'),
    false,
    'an execute command degrades to argv0/argc/hash',
  )
  assert.equal(dataFrames[3].data.payload.used, 10)

  // The frames are one line of JSON each: parseFrames() would have thrown otherwise.
  assert.equal(JSON.stringify(stream.text()).includes('\\u0000'), false)
  stream.close()
})

test('a finished run still streams its tail (the panel can read history offline)', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const { runId } = harness.store.create({ title: 'done already' })
  harness.store.append(runId, { type: 'message', text: 'last words' })
  harness.store.setStatus(runId, 'ended')

  const stream = await harness.open(eventUrl(runId))
  assert.deepEqual(stream.ids(), [1])
  assert.equal(stream.frames().find((frame) => frame.event === 'hello').data.status, 'ended')
  assert.equal(stream.res.writableEnded, false, 'a ended run does not close the pipe (the client decides)')
  stream.close()
})

// ---------------------------------------------------------------------------
// Resume: ?after= and Last-Event-ID
// ---------------------------------------------------------------------------

test('?after= resumes from a seq and Last-Event-ID overrides it', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const { runId } = harness.store.create()
  for (let i = 1; i <= 5; i += 1) harness.store.append(runId, { type: 'message', text: `m${i}` })

  const byQuery = await harness.open(`${eventUrl(runId)}?after=2`)
  assert.deepEqual(byQuery.ids(), [3, 4, 5], 'the query cursor is where the client stopped reading')
  byQuery.close()

  const byHeader = await harness.open(`${eventUrl(runId)}?after=1`, { 'last-event-id': '4' })
  assert.deepEqual(byHeader.ids(), [5], 'the browser knows better than a reused URL')
  byHeader.close()

  const caughtUp = await harness.open(eventUrl(runId), { 'last-event-id': '5' })
  assert.deepEqual(caughtUp.ids(), [], 'a caught-up client gets no replay')
  caughtUp.close()

  const emptyHeader = await harness.open(`${eventUrl(runId)}?after=4`, { 'last-event-id': '' })
  assert.deepEqual(emptyHeader.ids(), [5], 'an empty header means "no cursor"')
  emptyHeader.close()
})

// ---------------------------------------------------------------------------
// Push + heartbeat
// ---------------------------------------------------------------------------

test('events emitted after the connection opens are pushed on the next tick', async (t) => {
  const harness = createHarness({ sse: { tickMs: 5 } })
  t.after(() => harness.dispose())
  const { runId } = harness.store.create()
  const stream = await harness.open(eventUrl(runId))
  assert.deepEqual(stream.ids(), [])

  harness.store.append(runId, { type: 'message', text: 'live one' })
  await delay(40)
  assert.deepEqual(stream.ids(), [1])

  harness.store.append(runId, { type: 'message', text: 'live two' })
  await delay(40)
  assert.deepEqual(stream.ids(), [1, 2], 'the cursor advances, so nothing is sent twice')
  stream.close()
})

test('an idle stream sends comment heartbeats and stops as soon as it closes', async (t) => {
  const harness = createHarness({ sse: { heartbeatMs: 10, tickMs: IDLE_HEARTBEAT_MS } })
  t.after(() => harness.dispose())
  const { runId } = harness.store.create()
  const stream = await harness.open(eventUrl(runId))

  await delay(45)
  const beats = stream.frames().filter((frame) => frame.comment?.startsWith('heartbeat'))
  assert.ok(beats.length >= 2, `expected at least two heartbeats, got ${beats.length}`)
  assert.equal(stream.res.writableEnded, false, 'a heartbeat is not a close')

  stream.close()
  const frozen = stream.text().length
  await delay(40)
  assert.equal(stream.text().length, frozen, 'the heartbeat timer is gone after close')
})

// ---------------------------------------------------------------------------
// Back-pressure: a client that stopped reading is dropped, not buffered
// ---------------------------------------------------------------------------

test('a client that stops reading is disconnected instead of buffered forever', async (t) => {
  const harness = createHarness({ sse: { tickMs: 5, maxPendingBytes: 32 } })
  t.after(() => harness.dispose())
  const { runId } = harness.store.create()
  const stream = await harness.open(eventUrl(runId))

  // Now the socket buffer is full: every following write is queued, not delivered.
  stream.res.accepting = false
  harness.store.append(runId, { type: 'message', text: 'x'.repeat(400) })
  await delay(40)

  assert.equal(stream.res.destroyed, true, 'the stuck socket was dropped, not buffered')
  assert.match(stream.text(), /: closing slow client/, 'and it said why before hanging up')

  const frozen = stream.text().length
  harness.store.append(runId, { type: 'message', text: 'never delivered' })
  await delay(40)
  assert.equal(stream.text().length, frozen, 'nothing is written after a slow-client close')
})

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------

test('closing releases the tick and the listeners, so nothing keeps polling', async (t) => {
  const harness = createHarness({ sse: { tickMs: 5, heartbeatMs: 10 } })
  t.after(() => harness.dispose())
  const { runId } = harness.store.create()
  const stream = await harness.open(eventUrl(runId))

  assert.equal(stream.req.listenerCount('close'), 1)
  assert.equal(stream.res.listenerCount('close'), 1)
  assert.equal(stream.res.listenerCount('drain'), 1)

  stream.close()

  assert.equal(stream.res.writableEnded, true)
  assert.equal(stream.req.listenerCount('close'), 0, 'no listener survives the connection')
  assert.equal(stream.res.listenerCount('close'), 0)
  assert.equal(stream.res.listenerCount('drain'), 0)

  const frozen = stream.text().length
  harness.store.append(runId, { type: 'message', text: 'after the client left' })
  await delay(40)
  assert.equal(stream.text().length, frozen, 'the tick timer is gone too')
})

test('unloading the plugin closes every open stream', async (t) => {
  const harness = createHarness({ sse: { heartbeatMs: 10, tickMs: 5 } })
  t.after(() => harness.dispose())
  const first = harness.store.create({ title: 'a' })
  const second = harness.store.create({ title: 'b' })
  const one = await harness.open(eventUrl(first.runId))
  const two = await harness.open(eventUrl(second.runId))

  harness.dispose()

  assert.equal(one.res.writableEnded, true)
  assert.equal(two.res.writableEnded, true)
  assert.deepEqual(harness.routes, [], 'the route table is emptied by unload')
})

test('a stream whose run is evicted closes instead of heartbeating a ghost', async (t) => {
  const harness = createHarness({ sse: { tickMs: 5 } })
  t.after(() => harness.dispose())
  const { runId } = harness.store.create()
  harness.store.append(runId, { type: 'message', text: 'about to be forgotten' })
  harness.store.setStatus(runId, 'ended')
  const stream = await harness.open(eventUrl(runId))
  assert.deepEqual(stream.ids(), [1])

  harness.store.evictFinished(0)
  await delay(40)

  assert.equal(stream.res.writableEnded, true, 'the client is told the run is gone')
  assert.match(stream.text(), /was evicted; closing/)
})

// ---------------------------------------------------------------------------
// Honest failures (JSON, before any SSE header)
// ---------------------------------------------------------------------------

test('an unknown run, a bad cursor and a wrong method answer JSON, not a broken stream', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const { runId } = harness.store.create()

  const missing = await harness.open('/antigravity/runs/nope/events')
  assert.equal(missing.res.statusCode, 404)
  assert.match(missing.res.headers['content-type'], /^application\/json/)
  assert.equal(missing.res.writableEnded, true)
  assert.equal(parseJSON(missing.text()).error.code, 'run_not_found')
  assert.ok(parseJSON(missing.text()).error.hint)

  for (const target of [`${eventUrl(runId)}?after=abc`, `${eventUrl(runId)}?after=-1`]) {
    const bad = await harness.open(target)
    assert.equal(bad.res.statusCode, 400, target)
    assert.equal(parseJSON(bad.text()).error.code, 'invalid_after')
    assert.equal(bad.res.headersSent, true)
    assert.doesNotMatch(bad.res.headers['content-type'], /event-stream/)
  }

  const badHeader = await harness.open(eventUrl(runId), { 'last-event-id': 'not-a-seq' })
  assert.equal(badHeader.res.statusCode, 400)
  assert.equal(
    parseJSON(badHeader.text()).error.code,
    'invalid_last_event_id',
    'a broken reconnect header names itself, not "after"',
  )
  assert.ok(parseJSON(badHeader.text()).error.hint)

  // Same route, different verb. Driven directly because `open()` always sends GET.
  const post = createReq(eventUrl(runId))
  post.method = 'POST'
  const postRes = createRes()
  await matchRoute(harness.routes, eventUrl(runId)).handler(post, postRes)
  assert.equal(postRes.statusCode, 405)
  assert.equal(postRes.headers.allow, 'GET')
  assert.equal(parseJSON(postRes.chunks.join('')).error.code, 'method_not_allowed')
})

function parseJSON(text) {
  return JSON.parse(text)
}

// ---------------------------------------------------------------------------
// Gap
// ---------------------------------------------------------------------------

test('a cursor that fell out of the retained window gets an explicit gap frame', async (t) => {
  const store = createRunStore({ maxEvents: 2, now: () => NOW })
  const harness = createHarness({ store })
  t.after(() => harness.dispose())
  const { runId } = store.create()
  for (let i = 1; i <= 3; i += 1) store.append(runId, { type: 'message', text: `m${i}` })

  const stream = await harness.open(`${eventUrl(runId)}?after=0`)
  const frames = stream.frames()
  const gapIndex = frames.findIndex((frame) => frame.event === 'gap')
  const firstEventIndex = frames.findIndex((frame) => frame.id !== null)

  assert.ok(gapIndex >= 0, 'losing history must be said out loud')
  assert.ok(gapIndex < firstEventIndex, 'the gap frame precedes the events it explains')
  assert.equal(frames[gapIndex].data.firstSeq, 2)
  assert.deepEqual(stream.ids(), [2, 3], 'what is still retained is delivered')
  stream.close()
})

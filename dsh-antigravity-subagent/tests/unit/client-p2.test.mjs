/**
 * Frontend P2 unit tests for `client/client.js` + `client/i18n.mjs`
 * (O-13 SSE transport, O-14 failure toast, O-15 run list page, O-18 export,
 * O-19 bilingual copy).
 *
 * Same harness style as `tests/unit/client.test.mjs`: no browser and no deep
 * render. The bundle registers through `window.__ModuleLoader__`, so a fake
 * loader captures the factory and a fake `ctx.slots` records registrations.
 * Everything else is asserted on the exported pure helpers, which is where the
 * contract actually lives (transport decision, seq cursor, export payload,
 * toast model, list formatting).
 *
 * Run: `node --test tests/unit/client-p2.test.mjs` from dsh-antigravity-subagent/.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import * as i18n from '../../client/i18n.mjs'

const CLIENT_PATH = path.resolve(import.meta.dirname, '../../client/client.js')

/** Minimal React surface; hooks return inert values. */
function makeFakeReact() {
  const hook = (value) => (typeof value === 'function' ? value() : value)
  return {
    createElement: (type, props, ...children) => ({ type, props: props || null, children }),
    useState: (initial) => [hook(initial), () => undefined],
    useEffect: () => undefined,
    useRef: (initial) => ({ current: initial }),
    useMemo: (factory) => factory(),
    useCallback: (fn) => fn
  }
}

/** Evaluate the Module Loader bundle and return the plugin exports. */
function loadClientModule() {
  assert.ok(fs.existsSync(CLIENT_PATH), `missing client bundle: ${CLIENT_PATH}`)
  const source = fs.readFileSync(CLIENT_PATH, 'utf8')
  let registration = null
  const sandboxWindow = {
    __ModuleLoader__: {
      load(entry) {
        registration = entry
      }
    }
  }
  // eslint-disable-next-line no-new-func
  const evaluate = new Function('window', source)
  evaluate(sandboxWindow)
  assert.ok(registration, 'client must register through window.__ModuleLoader__.load')
  const exports = registration.factory((id) => {
    if (id === 'react') return makeFakeReact()
    throw new Error(`unexpected require(${JSON.stringify(id)}): the client bundle must not import third parties`)
  })
  return { exports, registration, source }
}

/** Fake client context; `deniedSlots` simulates a Host without that slot. */
function makeContext(options = {}) {
  const registrations = []
  const injections = []
  const disposals = []
  const effectCleanups = []
  const layoutCalls = []
  const denied = new Set(options.deniedSlots || [])
  const layout = {
    panelInfo: { getSnapshot: () => ({ activePanelId: options.activePanelId ?? null }) },
    selectPanel: (id) => {
      layoutCalls.push(id)
    }
  }
  const slots = {
    inject(key, callback) {
      if (denied.has(key)) throw new Error(`no slot ${key}`)
      injections.push(key)
      const off = callback()
      return () => {
        if (typeof off === 'function') off()
      }
    },
    register(registrationOptions, Component) {
      if (denied.has(registrationOptions.name)) throw new Error(`no slot ${registrationOptions.name}`)
      registrations.push({ options: registrationOptions, Component })
      return () => {
        disposals.push(registrationOptions)
      }
    }
  }
  const ctx = {
    slots,
    effect(callback) {
      const cleanup = callback()
      if (typeof cleanup === 'function') effectCleanups.push(cleanup)
      return () => {
        if (typeof cleanup === 'function') cleanup()
      }
    },
    inject(names, callback) {
      assert.deepEqual(names, ['layout'])
      callback({ layout })
    },
    get() {
      return undefined
    }
  }
  return { ctx, layout, registrations, injections, disposals, effectCleanups, layoutCalls }
}

/** Text of a (fake) React tree, for list/table assertions. */
function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (typeof node === 'object') {
    const props = node.props || {}
    const own = typeof node.textContent === 'string' ? node.textContent : ''
    return [own, textOf(props.label), textOf(props.title), textOf(props.hint), textOf(props.value), textOf(node.children)].join(' ')
  }
  return ''
}

/** Fake EventSource: records urls and lets the test drive frames/failures. */
function makeFakeEventSource() {
  const instances = []
  class FakeEventSource {
    constructor(url) {
      this.url = url
      this.closed = false
      this.listeners = new Map()
      instances.push(this)
    }

    close() {
      this.closed = true
    }

    addEventListener(name, handler) {
      const list = this.listeners.get(name) || []
      list.push(handler)
      this.listeners.set(name, list)
    }

    emit(payload) {
      if (this.onmessage) this.onmessage({ data: typeof payload === 'string' ? payload : JSON.stringify(payload) })
    }

    fail() {
      if (this.onerror) this.onerror({})
    }

    fire(name) {
      for (const handler of this.listeners.get(name) || []) handler({})
    }

    last() {
      return instances[instances.length - 1]
    }
  }
  return { FakeEventSource, instances }
}

/** A DOM stub just big enough for the minimal failure toast. */
function makeFakeDocument() {
  const created = []
  const makeNode = (tagName) => {
    const node = {
      tagName: String(tagName).toUpperCase(),
      children: [],
      attributes: {},
      style: {},
      textContent: '',
      parentNode: null,
      listeners: {},
      setAttribute(name, value) {
        this.attributes[name] = String(value)
      },
      getAttribute(name) {
        return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null
      },
      addEventListener(name, handler) {
        this.listeners[name] = handler
      },
      click() {
        if (typeof this.listeners.click === 'function') this.listeners.click({})
      },
      appendChild(child) {
        child.parentNode = this
        this.children.push(child)
        return child
      },
      removeChild(child) {
        const index = this.children.indexOf(child)
        if (index >= 0) this.children.splice(index, 1)
        child.parentNode = null
        return child
      }
    }
    created.push(node)
    return node
  }
  const body = makeNode('body')
  const document = {
    body,
    createElement: (tagName) => makeNode(tagName),
    querySelector: () => body
  }
  return { document, body, created }
}

const { exports, source } = loadClientModule()
const api = exports.__test || {}

/* ------------------------------------------------------------------ *
 * O-19 first: the tables everything else renders from.
 * ------------------------------------------------------------------ */

test('i18n: zh and en carry the same non-empty keys with the same placeholders', () => {
  const zhKeys = Object.keys(i18n.MESSAGES.zh)
  const enKeys = Object.keys(i18n.MESSAGES.en)
  assert.ok(zhKeys.length > 100, `expected a real copy table, got ${zhKeys.length} keys`)
  assert.deepEqual([...zhKeys].sort(), [...enKeys].sort(), 'zh/en key sets must match')
  for (const key of zhKeys) {
    assert.equal(typeof i18n.MESSAGES.zh[key], 'string', `zh[${key}] must be a string`)
    assert.equal(typeof i18n.MESSAGES.en[key], 'string', `en[${key}] must be a string`)
    assert.ok(i18n.MESSAGES.zh[key].length > 0, `zh[${key}] must not be empty`)
    assert.ok(i18n.MESSAGES.en[key].length > 0, `en[${key}] must not be empty`)
    assert.deepEqual(
      i18n.placeholdersOf(key, 'zh'),
      i18n.placeholdersOf(key, 'en'),
      `placeholders of ${key} must match across locales`
    )
  }
})

test('i18n: t() interpolates, falls back to the key, and normalizes locales', () => {
  assert.equal(i18n.t('panel.brand', {}, 'zh'), '反重力')
  assert.equal(i18n.t('panel.brand', {}, 'en'), 'Antigravity')
  assert.equal(i18n.t('list.count', { count: 3 }, 'zh'), '3 次运行')
  assert.equal(i18n.t('list.count', { count: 3 }, 'en'), '3 runs')
  assert.equal(i18n.t('nope.missing', {}, 'zh'), 'nope.missing', 'unknown keys stay visible')
  assert.equal(i18n.t('list.count', {}, 'zh'), '{count} 次运行', 'missing params keep the placeholder')
  assert.equal(i18n.normalizeLocale('zh-CN'), 'zh')
  assert.equal(i18n.normalizeLocale('en-US'), 'en')
  assert.equal(i18n.normalizeLocale('fr-FR'), 'zh', 'unknown locales fall back to zh')
  assert.equal(i18n.pickLocale(['fr', 'en-GB']), 'en')
})

test('i18n: the bundle mirror is deep-equal to client/i18n.mjs (no drift)', () => {
  assert.ok(api.messages, 'the bundle must expose its embedded table for this drift test')
  assert.deepEqual(Object.keys(api.messages).sort(), ['en', 'zh'])
  assert.deepEqual(api.messages.zh, i18n.MESSAGES.zh, 'zh mirror drifted from client/i18n.mjs')
  assert.deepEqual(api.messages.en, i18n.MESSAGES.en, 'en mirror drifted from client/i18n.mjs')
})

test('i18n: every i18n-looking literal in the bundle exists in the tables', () => {
  const nonI18nLiterals = new Set([
    'application/json',
    'text/markdown',
    'application/octet-stream',
    // Host slot names, not copy keys.
    'sidebar.panellist',
    'sidebar.nav.tab',
    'sidebar.page',
    'shell.overlay',
    'conversation.input.left'
  ])
  const literals = new Set()
  for (const match of source.matchAll(/'([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9_]+)+)'/g)) {
    literals.add(match[1])
  }
  for (const literal of literals) {
    if (nonI18nLiterals.has(literal)) continue
    assert.ok(
      Object.hasOwn(i18n.MESSAGES.zh, literal),
      `literal ${JSON.stringify(literal)} looks like a copy key but is not in client/i18n.mjs`
    )
  }
  // Every key referenced through t('...') must resolve in both locales.
  for (const match of source.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) {
    assert.ok(Object.hasOwn(i18n.MESSAGES.zh, match[1]), `t(${match[1]}) is missing from the zh table`)
    assert.ok(Object.hasOwn(i18n.MESSAGES.en, match[1]), `t(${match[1]}) is missing from the en table`)
  }
})

/* ------------------------------------------------------------------ *
 * O-15 registration: nav tab + page, and the main panel stays detail.
 * ------------------------------------------------------------------ */

test('O-15: registers sidebar.nav.tab + sidebar.page for the run list page', () => {
  const harness = makeContext()
  exports.apply(harness.ctx)

  const navTab = harness.registrations.find(
    (entry) => entry.options.name === 'sidebar.nav.tab' && entry.options.id === 'antigravity-runs'
  )
  assert.ok(navTab, 'sidebar.nav.tab registration missing')
  assert.equal(navTab.options.order, 13)
  assert.equal(typeof navTab.options.label, 'function')
  assert.equal(navTab.options.label(), '运行清单')
  assert.equal(typeof navTab.Component, 'function')

  const page = harness.registrations.find(
    (entry) => entry.options.name === 'sidebar.page' && entry.options.key === 'antigravity-runs'
  )
  assert.ok(page, 'sidebar.page registration missing')
  assert.equal(typeof page.Component, 'function')

  // The main panel stays registered: O-15 turns it into the detail surface.
  const main = harness.registrations.find((entry) => entry.options.name === 'main' && entry.options.key === 'antigravity')
  assert.ok(main, 'main panel registration missing')

  for (const entry of harness.registrations) {
    assert.equal(Object.hasOwn(entry.options, 'priority'), false, 'register options must not carry priority')
  }
  // The detail panel may only jump to the整页 when both slots landed.
  assert.match(source, /agvHasRunsPage/)
})

test('O-14: failure toast rides shell.overlay and never carries priority', () => {
  const harness = makeContext()
  exports.apply(harness.ctx)
  const overlay = harness.registrations.find(
    (entry) => entry.options.name === 'shell.overlay' && entry.options.id === 'antigravity'
  )
  assert.ok(overlay, 'shell.overlay registration missing')
  assert.equal(typeof overlay.Component, 'function')
  assert.equal(Object.hasOwn(overlay.options, 'priority'), false)
})

test('O-15/O-14: a Host without those slots still loads (registration is skipped)', () => {
  const harness = makeContext({ deniedSlots: ['sidebar.nav.tab', 'sidebar.page', 'shell.overlay'] })
  assert.doesNotThrow(() => exports.apply(harness.ctx))
  assert.ok(harness.registrations.some((entry) => entry.options.name === 'main'))
  assert.equal(harness.registrations.some((entry) => entry.options.name === 'sidebar.nav.tab'), false)
  assert.ok(harness.effectCleanups.length === 1)
})

test('O-19: labels are thunks that follow the current locale', () => {
  const harness = makeContext()
  exports.apply(harness.ctx)
  const panelRow = harness.registrations.find(
    (entry) => entry.options.name === 'sidebar.panellist' && entry.options.id === 'antigravity'
  )
  const navRow = harness.registrations.find(
    (entry) => entry.options.name === 'sidebar.nav.tab' && entry.options.id === 'antigravity-runs'
  )
  assert.equal(panelRow.options.label(), '反重力')
  assert.equal(navRow.options.label(), '运行清单')
  api.setLocale('en')
  try {
    assert.equal(panelRow.options.label(), 'Antigravity')
    assert.equal(navRow.options.label(), 'Runs')
  } finally {
    api.setLocale('zh')
  }
  assert.equal(panelRow.options.label(), '反重力')
})

test('unload disposes every new registration too', () => {
  const harness = makeContext({ activePanelId: 'antigravity-runs' })
  exports.apply(harness.ctx)
  harness.effectCleanups[0]()
  assert.deepEqual(harness.layoutCalls, [null], 'the run-list page must also be released')
  assert.equal(harness.disposals.length, harness.registrations.length)
})

/* ------------------------------------------------------------------ *
 * O-13 transport: SSE first, two failures (or non-loopback) -> polling.
 * ------------------------------------------------------------------ */

test('O-13: transport is SSE only on loopback with EventSource and no failure yet', () => {
  assert.equal(api.transportDecision({ hasEventSource: true, loopback: true }).mode, 'sse')
  assert.deepEqual(api.transportDecision({ hasEventSource: true, loopback: false }), {
    mode: 'poll',
    reason: 'transport.reason.nonLoopback'
  })
  assert.deepEqual(api.transportDecision({ hasEventSource: false, loopback: true }), {
    mode: 'poll',
    reason: 'transport.reason.unsupported'
  })
  assert.deepEqual(api.transportDecision({ hasEventSource: true, loopback: true, disabled: true }), {
    mode: 'poll',
    reason: 'transport.reason.failed'
  })
  assert.deepEqual(api.transportDecision({ hasEventSource: true, loopback: true, runActive: false }), {
    mode: 'poll',
    reason: 'transport.reason.terminal'
  })
  assert.equal(api.isLoopbackHost('127.0.0.1'), true)
  assert.equal(api.isLoopbackHost('localhost'), true)
  assert.equal(api.isLoopbackHost('[::1]'), true)
  assert.equal(api.isLoopbackHost('127.0.0.2'), true)
  assert.equal(api.isLoopbackHost('0.0.0.0'), false)
  assert.equal(api.isLoopbackHost('dsh.example.com'), false)
  assert.equal(api.isLoopbackHost(''), false)
})

test('O-13: frame parser accepts page/array/single/done and rejects junk', () => {
  // The route's documented wire frame: one redacted envelope per `data:` line.
  const envelope = {
    v: 1,
    kind: 'tool',
    payload: { callId: 'c1', name: 'read_file', kind: 'read', title: 'README.md', status: 'completed' },
    redactions: [],
    seq: 4,
    t: 5
  }
  const parsedEnvelope = api.parseSsePayload(JSON.stringify(envelope))
  assert.equal(parsedEnvelope.events.length, 1)
  assert.deepEqual(parsedEnvelope.events[0], envelope)
  assert.equal(parsedEnvelope.lastSeq, 4)
  // The event view can consume that envelope without a second transport shape.
  const rows = api.upsertToolCalls(parsedEnvelope.events)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, 'README.md')

  assert.deepEqual(api.parseSsePayload('{"events":[{"seq":1}],"run":{"runId":"r"}}'), {
    events: [{ seq: 1 }],
    run: { runId: 'r' },
    gap: false,
    dropped: 0,
    lastSeq: null,
    done: false
  })
  assert.deepEqual(api.parseSsePayload([{ seq: 2 }]), { events: [{ seq: 2 }], done: false })
  assert.deepEqual(api.parseSsePayload('{"seq":3,"type":"message","text":"hi"}'), {
    events: [{ seq: 3, type: 'message', text: 'hi' }],
    done: false,
    lastSeq: 3
  })
  assert.equal(api.parseSsePayload('{"done":true}').done, true)
  assert.equal(api.parseSsePayload('{"ok":false,"error":"x"}'), null)
  assert.equal(api.parseSsePayload('not json'), null)
  assert.equal(api.parseSsePayload(''), null)
  assert.equal(api.parseSsePayload('{}'), null)
})

test('O-13: SSE opens the documented route with after=, delivers frames, and reconnects with the cursor', () => {
  const { FakeEventSource, instances } = makeFakeEventSource()
  const frames = []
  const failures = []
  const fallbacks = []
  const transport = api.createSseTransport({
    EventSourceImpl: FakeEventSource,
    after: 0,
    urlFor: (after) => `/antigravity/runs/r1/events?after=${after}`,
    onFrame: (frame) => frames.push(frame),
    onFailure: (info) => failures.push(info),
    onFallback: (info) => fallbacks.push(info)
  })

  assert.equal(instances.length, 1)
  assert.match(instances[0].url, /\/antigravity\/runs\/r1\/events\?after=0$/)

  instances[0].emit({ events: [{ seq: 5 }, { seq: 6 }], run: { runId: 'r1', status: 'running' } })
  assert.equal(frames.length, 1)
  assert.equal(frames[0].after, 6, 'the cursor advances to the last seq of the frame')

  // First failure: reconnect once with the advanced cursor (no loss, no duplicate).
  instances[0].fail()
  assert.equal(instances.length, 2)
  assert.equal(failures.length, 1)
  assert.equal(fallbacks.length, 0)
  assert.match(instances[1].url, /after=6$/)
  assert.equal(instances[0].closed, true)

  // Second failure: downgrade to polling, and never flap back.
  instances[1].fail()
  assert.equal(fallbacks.length, 1)
  assert.deepEqual(fallbacks[0], { reason: 'error', failures: 2, after: 6 })
  assert.equal(instances.length, 2, 'no third EventSource after the fallback')
  assert.equal(instances[1].closed, true)

  transport.close()
  transport.close()
  assert.equal(instances.length, 2)
})

test('O-13: a malformed frame counts as a failure and the second one falls back', () => {
  const { FakeEventSource, instances } = makeFakeEventSource()
  const fallbacks = []
  api.createSseTransport({
    EventSourceImpl: FakeEventSource,
    after: 3,
    urlFor: (after) => `/e?after=${after}`,
    onFrame: () => undefined,
    onFallback: (info) => fallbacks.push(info)
  })
  instances[0].emit('<<not json>>')
  assert.equal(instances.length, 2, 'first parse failure reconnects')
  assert.match(instances[1].url, /after=3$/)
  instances[1].emit('{}')
  assert.equal(fallbacks.length, 1)
  assert.equal(fallbacks[0].reason, 'parse')
})

test('O-13: a done frame closes without a fallback', () => {
  const { FakeEventSource, instances } = makeFakeEventSource()
  const fallbacks = []
  const transport = api.createSseTransport({
    EventSourceImpl: FakeEventSource,
    urlFor: (after) => `/e?after=${after}`,
    onFallback: (info) => fallbacks.push(info)
  })
  instances[0].emit({ done: true })
  assert.equal(instances[0].closed, true)
  assert.equal(fallbacks.length, 0)
  assert.equal(transport.stats().closed, true)
})

test('O-13: the gap control frame flags the gap without jumping the cursor', () => {
  const { FakeEventSource, instances } = makeFakeEventSource()
  const frames = []
  const transport = api.createSseTransport({
    EventSourceImpl: FakeEventSource,
    after: 4,
    urlFor: (after) => `/e?after=${after}`,
    onFrame: (frame) => frames.push(frame)
  })
  instances[0].fire('gap')
  // No data on the event: still a gap, still the same cursor.
  assert.equal(frames.length, 1)
  assert.equal(frames[0].gap, true)
  assert.equal(frames[0].after, 4)
  assert.equal(transport.stats().after, 4, 'gap must not advance the cursor (the batch is still on the wire)')

  instances[0].emit({ seq: 9, type: 'message', text: 'x' })
  assert.equal(transport.stats().after, 9)
  instances[0].fire('hello')
  assert.equal(frames.length, 2, 'hello is not an event frame')
  assert.equal(transport.stats().failures, 0)
})

test('O-13: switching transports loses nothing and duplicates nothing', () => {
  // One shared cursor, exactly like the Panel: SSE batch, then a poll page.
  const cursor = {}
  const seen = []
  let events = []
  const applyBatch = (events2) => {
    const id = 'r1'
    cursor[id] = api.advanceCursor(cursor, id, events2)
    events = api.mergeBatch(events, events2)
    seen.push(...events2.map((event) => event.seq))
  }
  applyBatch([{ seq: 1, type: 'message', text: 'a' }, { seq: 2, type: 'message', text: 'b' }])
  assert.equal(cursor.r1, 2)
  // Polling resumes with after=2 and the server replays seq 2 (inclusive edge).
  applyBatch([{ seq: 2, type: 'message', text: 'b' }, { seq: 3, type: 'message', text: 'c' }])
  assert.equal(cursor.r1, 3)
  assert.deepEqual(events.map((event) => event.seq), [1, 2, 3])
  assert.equal(events.map((event) => event.text).join(''), 'abc')
  // SSE frame arrives after the poll: dedupe still holds.
  applyBatch([{ seq: 3, type: 'message', text: 'c' }, { seq: 4, type: 'message', text: 'd' }])
  assert.equal(cursor.r1, 4)
  assert.deepEqual(events.map((event) => event.seq), [1, 2, 3, 4])
})

test('O-13: the panel consumes the SSE route through EventSource, polling stays as fallback', () => {
  assert.match(source, /runs\/\$\{encodeURIComponent\(activeRunId\)\}\/events/)
  assert.match(source, /createSseTransport\(/)
  assert.match(source, /EventSourceImpl: hasEventSource\(\) \? EventSource : null/)
  assert.match(source, /SSE_FAILURE_LIMIT = 2/)
  // The poller still uses after= and only fetches events when SSE is off.
  assert.match(source, /transportMode !== 'sse'/)
  assert.match(source, /\{ after \}/)
})

/* ------------------------------------------------------------------ *
 * O-14 failure toast model + minimal DOM fallback.
 * ------------------------------------------------------------------ */

test('O-14: only terminal failures are toasted, once each, capped with a count', () => {
  const runs = [
    { runId: 'r1', status: 'failed', title: 'A', failure: { stage: 'timeout' } },
    { runId: 'r2', status: 'running', title: 'B' },
    { runId: 'r3', status: 'failed', title: '', failure: { category: 'protocol' } },
    { runId: 'r4', status: 'failed', failure: {} },
    { runId: 'r5', status: 'failed', title: 'E' },
    { runId: 'r6', status: 'failed', title: 'F' }
  ]
  const announced = new Set()
  const first = api.collectFailureToasts(runs, announced)
  assert.deepEqual(first.toasts.map((toast) => toast.runId), ['r1', 'r3', 'r4'])
  assert.equal(first.more, 2)
  assert.equal(first.toasts[0].reason, 'timeout')
  assert.equal(first.toasts[1].reason, 'protocol')
  assert.match(first.toasts[1].title, /r3/, 'a failed run without a title gets a run id label')

  const second = api.collectFailureToasts(runs, new Set(['r1', 'r3', 'r4', 'r5', 'r6']))
  assert.equal(second.toasts.length, 0)
  assert.equal(second.more, 0)
})

test('O-14: the DOM fallback mounts an alert, opens the run and cleans up', () => {
  const { document, body } = makeFakeDocument()
  const opened = []
  const dispose = api.mountDomFailureToast(
    document,
    { runId: 'r9', title: 'demo run', reason: 'protocol' },
    { onOpen: (runId) => opened.push(runId) }
  )
  assert.equal(body.children.length, 1)
  const card = body.children[0]
  assert.equal(card.getAttribute('role'), 'alert')
  assert.equal(card.getAttribute('data-agv-toast'), '1')
  assert.match(textOf(card), /运行失败|demo run|protocol/)
  const buttons = card.children.filter((child) => child.tagName === 'BUTTON')
  assert.equal(buttons.length, 2)
  buttons[0].click()
  assert.deepEqual(opened, ['r9'])
  buttons[1].click()
  assert.equal(body.children.length, 0, 'dismiss removes the card')
  dispose()
  assert.equal(body.children.length, 0)
  assert.doesNotThrow(() => dispose())
})

test('O-14: the DOM fallback is a no-op without a document', () => {
  assert.equal(typeof api.mountDomFailureToast(null, { runId: 'r' }, {}), 'function')
  assert.doesNotThrow(() => api.mountDomFailureToast(null, { runId: 'r' }, {})())
})

/* ------------------------------------------------------------------ *
 * O-15 list rendering (pure component) + O-18 export.
 * ------------------------------------------------------------------ */

test('O-15: the run list renders status/title/duration/usage and opens a row', () => {
  const runs = [
    {
      runId: 'r1',
      title: '审查 runner',
      status: 'running',
      mode: 'default',
      model: 'gemini-test',
      usage: { used: 25, size: 100 },
      createdAt: 1700000000000,
      counters: { toolCalls: 2, messages: 3, thoughts: 1 }
    },
    { runId: 'r2', status: 'ended', createdAt: 1700000000000, endedAt: 1700000065000 }
  ]
  const selected = []
  const table = api.components.RunListTable({
    runs,
    activeRunId: 'r1',
    now: 1700000030000,
    onSelect: (id) => selected.push(id)
  })
  const text = textOf(table)
  assert.match(text, /运行中/)
  assert.match(text, /已结束/)
  assert.match(text, /审查 runner/)
  assert.match(text, /25 \/ 100/, 'usage column shows used/size')
  assert.match(text, /25%/)
  assert.match(text, /状态/)
  assert.match(text, /耗时/)
  const rows = []
  for (const child of table.children) {
    for (const node of Array.isArray(child) ? child : [child]) {
      if (node && node.props && node.props.role === 'row') rows.push(node)
    }
  }
  assert.equal(rows.length, 3, 'header + two rows')
  const firstRow = rows[1]
  assert.equal(firstRow.props['aria-label'], '打开运行 审查 runner 的详情')
  firstRow.props.onClick()
  assert.deepEqual(selected, ['r1'])
  let prevented = false
  firstRow.props.onKeyDown({ key: 'Enter', preventDefault: () => { prevented = true } })
  assert.deepEqual(selected, ['r1', 'r1'])
  assert.equal(prevented, true)
  assert.equal(api.runUsageText({}), '—')
  assert.equal(api.runElapsedText({}, 0), '—')
})

test('O-18: JSON export drops thought text and command args', () => {
  const run = {
    runId: 'run-12345678abcd',
    title: 'demo',
    status: 'ended',
    mode: 'default',
    model: 'gemini-test',
    usage: { used: 1, size: 2 },
    counters: { toolCalls: 1, messages: 1, thoughts: 1 },
    createdAt: 1700000000000,
    endedAt: 1700000010000
  }
  const events = [
    { seq: 1, t: 1, type: 'message', text: '可见正文' },
    { seq: 2, t: 2, type: 'thought', text: 'SECRET_THOUGHT_TEXT' },
    {
      seq: 3,
      t: 3,
      type: 'tool',
      callId: 'c1',
      name: 'run_command',
      kind: 'execute',
      title: 'run',
      status: 'completed',
      command: { argv0: 'agy', argc: 3, hash: 'abc123', args: ['--dangerous-arg'] },
      outputText: 'ok',
      inputBytes: 12
    }
  ]
  const payload = api.buildRunExport({ run, events, format: 'json', now: 1700000020000 })
  assert.match(payload.filename, /^antigravity-run-12345678abcd-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json$/)
  assert.equal(payload.mime, 'application/json')
  assert.ok(!payload.content.includes('SECRET_THOUGHT_TEXT'), 'thought text must never be exported')
  assert.ok(!payload.content.includes('--dangerous-arg'), 'command args must never be exported')
  assert.ok(!payload.content.includes('rawContent'), 'file bodies must never be exported')
  assert.ok(payload.content.includes('可见正文'), 'message text is the point of the export')
  const parsed = JSON.parse(payload.content)
  assert.equal(parsed.schema, 'dsh-antigravity-run/1')
  assert.equal(parsed.run.runId, 'run-12345678abcd')
  assert.equal(parsed.summary.thoughtEvents, 1)
  assert.deepEqual(parsed.events.find((event) => event.type === 'thought'), {
    seq: 2,
    t: 2,
    type: 'thought',
    withheld: true
  })
  assert.equal(parsed.events.find((event) => event.type === 'tool').tool.command, undefined)
})

test('O-18: Markdown export is readable and equally redacted', () => {
  const payload = api.buildRunExport({
    run: { runId: 'r1', title: 'demo', status: 'failed', failure: { stage: 'protocol' }, createdAt: 0, endedAt: 1000 },
    events: [
      { seq: 1, type: 'message', text: '第一段' },
      { seq: 2, type: 'thought', text: 'SECRET_THOUGHT_TEXT' },
      {
        seq: 3,
        type: 'tool',
        callId: 'c1',
        kind: 'read',
        title: 'README.md',
        status: 'completed',
        command: { argv0: 'x', args: ['-sneaky'] }
      }
    ],
    format: 'md',
    now: 1000
  })
  assert.equal(payload.mime, 'text/markdown')
  assert.match(payload.filename, /\.md$/)
  assert.ok(!payload.content.includes('SECRET_THOUGHT_TEXT'))
  assert.ok(!payload.content.includes('-sneaky'))
  assert.match(payload.content, /反重力运行记录/)
  assert.match(payload.content, /第一段/)
  assert.match(payload.content, /README\.md/)
  assert.match(payload.content, /思考事件 1 条/)
  // Unknown formats degrade to JSON instead of throwing.
  assert.equal(api.buildRunExport({ run: {}, events: [], format: 'pdf' }).mime, 'application/json')
})

test('O-18: sanitizeExportEvent keeps only whitelisted fields', () => {
  const clean = api.sanitizeExportEvent({
    seq: 7,
    t: 9,
    type: 'tool',
    text: 'must not leak',
    tool: {
      callId: 'c1',
      name: 'write_file',
      kind: 'write',
      title: 'x.txt',
      status: 'completed',
      command: { argv0: 'agy', args: ['--token', 'abc'] },
      rawContent: 'FILE_BODY',
      file: { path: 'src/x.txt', bytes: 10 }
    }
  })
  assert.equal(clean.text, undefined, 'only message events may carry text')
  assert.equal(clean.tool.callId, 'c1')
  assert.equal(clean.tool.command, undefined)
  assert.equal(clean.tool.rawContent, undefined)
  assert.deepEqual(clean.tool.file, { path: 'src/x.txt', bytes: 10 })
})

/* ------------------------------------------------------------------ *
 * Selection bus (toast -> panel detail) and purity of the bundle.
 * ------------------------------------------------------------------ */

test('O-14: the selection bus delivers a run id and clears it on consume', () => {
  const bus = api.createRunSelectionBus()
  const seen = []
  const unsubscribe = bus.subscribe((id) => seen.push(id))
  bus.focus('r7')
  assert.deepEqual(seen, ['r7'])
  assert.deepEqual(seen, ['r7'], 'focus notifies live subscribers')
  assert.equal(bus.consume(), 'r7')
  assert.equal(bus.consume(), null, 'consume is one-shot')
  bus.focus('')
  assert.deepEqual(seen, ['r7'], 'empty ids are ignored')
  unsubscribe()
  bus.focus('r8')
  assert.deepEqual(seen, ['r7'], 'unsubscribed listeners stop receiving')
})

test('bundle purity: one React require, no markup injection, no literal colors, styles.insert', () => {
  assert.equal((source.match(/require\(/g) || []).length, 1)
  assert.match(source, /require\('react'\)/)
  assert.match(source, /styles\.insert\(STYLES\)/)
  assert.doesNotMatch(source, /dangerouslySetInnerHTML|innerHTML/)
  assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/)
  assert.doesNotMatch(source, /rgba?\(|hsla?\(/)
  // i18n modules stay third-party free too.
  const i18nSource = fs.readFileSync(path.resolve(import.meta.dirname, '../../client/i18n.mjs'), 'utf8')
  assert.doesNotMatch(i18nSource, /^\s*import\s/m, 'client/i18n.mjs must not import anything')
})

test('Panel and RunsPage render their shells without throwing (fake hooks)', () => {
  const panel = api.components.Panel({ agvContext: undefined })
  assert.equal(panel.type, 'div')
  assert.equal(panel.props.role, 'region')
  const panelText = textOf(panel)
  assert.match(panelText, /反重力/)
  assert.match(panelText, /只读通道/)
  assert.match(panelText, /运行清单/)
  assert.match(panelText, /导出 JSON/)
  assert.match(panelText, /传输：轮询/)

  const page = api.components.RunsPage({ agvContext: undefined })
  assert.match(textOf(page), /运行清单/)
  assert.match(textOf(page), /暂无运行/)
})

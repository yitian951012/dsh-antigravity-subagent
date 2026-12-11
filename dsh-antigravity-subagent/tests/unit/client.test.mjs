/**
 * Frontend unit tests for `client/client.js` (obs-contract §5, O-6/O-7/O-8/O-9).
 *
 * No browser DOM and no deep render: the bundle registers itself through
 * `window.__ModuleLoader__`, so a tiny fake loader captures the factory and a fake
 * `ctx.slots` records every `inject`/`register` call. That is enough to pin the
 * contract the host depends on:
 *   - `exports.inject = ['slots']`, two panel slots (`sidebar.panellist` + `main`);
 *   - `label` is a thunk returning 反重力 (locale re-read without re-registering);
 *   - registrations live inside `ctx.effect`, so unload disposes them and clears the
 *     active panel through `layout.selectPanel(null)`;
 *   - no registration passes `priority` (the browser-half facade assigns it);
 *   - the poll-delay calculator is exported and implements 400ms active / 3s idle /
 *     15s hidden.
 *
 * The data-shape helpers are also exercised as pure functions (dedupe by seq, tool
 * upsert by callId with a monotonic status, chunk concatenation, quota `—`).
 *
 * Run: `node --test tests/unit/client.test.mjs` from dsh-antigravity-subagent/.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const CLIENT_PATH = path.resolve(import.meta.dirname, '../../client/client.js')

/** Minimal React surface: the module only calls createElement outside a render. */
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

/** Evaluate the Module Loader bundle and return the plugin exports it produced. */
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
  // Same-realm evaluation: the bundle is plain browser JS with no imports, so a
  // Function wrapper is enough and keeps fixture objects realm-compatible.
  // eslint-disable-next-line no-new-func
  const evaluate = new Function('window', source)
  evaluate(sandboxWindow)
  assert.ok(registration, 'client must register through window.__ModuleLoader__.load')
  assert.equal(registration.id, 'dsh-antigravity-subagent')
  assert.equal(typeof registration.factory, 'function')
  const fakeReact = makeFakeReact()
  const exports = registration.factory((id) => {
    if (id === 'react') return fakeReact
    throw new Error(`unexpected require(${JSON.stringify(id)}): the client bundle must not import third parties`)
  })
  return { exports, registration, source }
}

/** Fake client context: effects run immediately, slot registrations are recorded. */
function makeContext(options = {}) {
  const registrations = []
  const injections = []
  const disposals = []
  const effectCleanups = []
  const layoutCalls = []
  const layout = {
    panelInfo: {
      getSnapshot: () => ({ activePanelId: options.activePanelId ?? null })
    },
    selectPanel: (id) => {
      layoutCalls.push(id)
    }
  }
  const slots = {
    inject(key, callback) {
      injections.push(key)
      const off = callback()
      return () => {
        if (typeof off === 'function') off()
      }
    },
    register(registrationOptions, Component) {
      registrations.push({ options: registrationOptions, Component })
      return () => {
        disposals.push(registrationOptions)
      }
    }
  }
  const ctx = {
    slots,
    effect(callback, _label) {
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

const { exports, source } = loadClientModule()
const api = exports.__test || {}

test('exports inject [slots] plus a loadable apply', () => {
  assert.deepEqual(exports.inject, ['slots'])
  assert.equal(typeof exports.apply, 'function')
  assert.equal(exports.name, 'dsh-antigravity-subagent')
})

test('registers exactly the two panel slots: sidebar.panellist + main', () => {
  const harness = makeContext()
  exports.apply(harness.ctx)

  assert.ok(harness.injections.includes('sidebar.panellist'))
  assert.ok(harness.injections.includes('main'))
  // P1 composer chip is registered too, but it is not a main panel.
  assert.ok(harness.injections.includes('conversation.input.left'))

  const panelRows = harness.registrations.filter(
    (entry) => entry.options.name === 'sidebar.panellist' && entry.options.id === 'antigravity'
  )
  assert.equal(panelRows.length, 1)
  assert.equal(panelRows[0].options.order, 12)
  assert.equal(typeof panelRows[0].Component, 'function')

  const mainPanels = harness.registrations.filter(
    (entry) => entry.options.name === 'main' && entry.options.key === 'antigravity'
  )
  assert.equal(mainPanels.length, 1)
  assert.equal(typeof mainPanels[0].Component, 'function')

  // No third-party import path is reachable, and no entry may pass `priority`.
  for (const entry of harness.registrations) {
    assert.equal(Object.hasOwn(entry.options, 'priority'), false, 'register options must not carry priority')
  }
})

test('sidebar label is a thunk that resolves to 反重力', () => {
  const harness = makeContext()
  exports.apply(harness.ctx)
  const row = harness.registrations.find(
    (entry) => entry.options.name === 'sidebar.panellist' && entry.options.id === 'antigravity'
  )
  assert.ok(row, 'sidebar.panellist registration missing')
  assert.equal(typeof row.options.label, 'function')
  assert.equal(row.options.label(), '反重力')
})

test('unload runs the effect cleanup, disposes registrations and clears the active panel first', () => {
  const harness = makeContext({ activePanelId: 'antigravity' })
  exports.apply(harness.ctx)
  assert.equal(harness.effectCleanups.length, 1, 'all registrations must live in one ctx.effect')
  const cleanup = harness.effectCleanups[0]
  assert.equal(typeof cleanup, 'function')

  let releasedBeforePanelClear = null
  const originalSelect = harness.layout.selectPanel
  harness.layout.selectPanel = (id) => {
    releasedBeforePanelClear = harness.disposals.length
    originalSelect(id)
  }

  cleanup()

  assert.deepEqual(harness.layoutCalls, [null], 'active panel must be released with selectPanel(null)')
  assert.equal(releasedBeforePanelClear, 0, 'selectPanel(null) must happen before unregistering slots')
  assert.equal(harness.disposals.length, harness.registrations.length, 'every registration must be disposed')
})

test('unload leaves a different active panel alone', () => {
  const harness = makeContext({ activePanelId: 'conversation' })
  exports.apply(harness.ctx)
  harness.effectCleanups[0]()
  assert.deepEqual(harness.layoutCalls, [])
  assert.equal(harness.disposals.length, harness.registrations.length)
})

test('computePollDelayMs: active 400ms / idle 3s / hidden 15s', () => {
  assert.equal(typeof exports.computePollDelayMs, 'function')
  const poll = exports.computePollDelayMs
  assert.equal(poll({ hasActiveRun: true }), 400)
  assert.equal(poll({ hasActiveRun: false }), 3000)
  assert.equal(poll({ hidden: true }), 15000)
  assert.equal(poll({ hasActiveRun: true, hidden: true }), 15000, 'hidden wins over active')
  assert.equal(poll(), 3000, 'default is idle, never active')
})

test('cancel is a POST to the documented route with the X-DSH-Action header', () => {
  assert.match(source, /method:\s*'POST'/)
  assert.match(source, /'X-DSH-Action':\s*'cancel'/)
  assert.ok(source.includes('/runs/${encodeURIComponent(runId)}/cancel'))
})

test('plain-text rendering only: one React require, styles.insert, no markup injection or literal colors', () => {
  assert.equal((source.match(/require\(/g) || []).length, 1)
  assert.match(source, /require\('react'\)/)
  assert.match(source, /styles\.insert\(STYLES\)/)
  assert.doesNotMatch(source, /dangerouslySetInnerHTML|innerHTML/)
  assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/)
  assert.doesNotMatch(source, /rgba?\(|hsla?\(/)
})

test('mergeRunEvents dedupes by seq and keeps first-seen order', () => {
  assert.equal(typeof api.mergeRunEvents, 'function')
  const first = api.mergeRunEvents([], [
    { seq: 1, t: 10, type: 'message', text: 'he' },
    { seq: 2, t: 11, type: 'message', text: 'llo' },
    { seq: 2, t: 11, type: 'message', text: 'llo' }
  ])
  assert.equal(first.length, 2)
  const second = api.mergeRunEvents(first, [
    { seq: 2, t: 11, type: 'message', text: 'llo' },
    { seq: 3, t: 12, type: 'message', text: '!' }
  ])
  assert.equal(second.length, 3)
  assert.deepEqual(second.map((event) => event.seq), [1, 2, 3])
  assert.equal(second.map((event) => event.text).join(''), 'hello!')
})

test('tool timeline upserts by callId and never regresses a terminal status', () => {
  assert.equal(typeof api.upsertToolCalls, 'function')
  const rows = api.upsertToolCalls([
    { seq: 1, t: 1, type: 'tool', callId: 'c1', name: 'run_command', kind: 'execute', title: 'sleep', status: 'pending' },
    { seq: 2, t: 2, type: 'tool', callId: 'c1', status: 'in_progress', title: 'Start-Sleep' },
    { seq: 3, t: 3, type: 'tool', callId: 'c1', status: 'completed' },
    // A late duplicate frame must not walk the row back.
    { seq: 4, t: 4, type: 'tool', callId: 'c1', status: 'pending' },
    // Envelope-shaped event (route egress form) for a second call.
    {
      seq: 5,
      t: 5,
      kind: 'tool',
      payload: {
        callId: 'c2',
        name: 'read_file',
        kind: 'read',
        title: 'README.md',
        status: 'completed',
        inputBytes: 12,
        outputBytes: 34
      }
    }
  ])
  assert.equal(rows.length, 2)
  const first = rows.find((row) => row.callId === 'c1')
  assert.equal(first.status, 'completed')
  assert.equal(first.kind, 'execute')
  assert.equal(first.seq, 4)
  const second = rows.find((row) => row.callId === 'c2')
  assert.equal(second.kind, 'read')
  assert.equal(second.inputBytes, 12)
  assert.equal(second.outputBytes, 34)
})

test('message chunks concatenate into one block, thoughts stay hidden by default', () => {
  assert.equal(typeof api.buildMessageBlocks, 'function')
  const events = api.mergeRunEvents([], [
    { seq: 1, t: 1, type: 'message', text: '第一段' },
    { seq: 2, t: 2, type: 'message', text: '，第二段。' },
    { seq: 3, t: 3, type: 'thought', text: '内部思考' },
    { seq: 4, t: 4, type: 'message', text: '收尾。' }
  ])
  const hidden = api.buildMessageBlocks(events, { showThoughts: false })
  assert.equal(hidden.length, 2)
  assert.equal(hidden[0].text, '第一段，第二段。')
  assert.equal(hidden[1].text, '收尾。')

  const shown = api.buildMessageBlocks(events, { showThoughts: true })
  assert.ok(shown.some((block) => block.kind === 'thought' && block.text === '内部思考'))
})

test('quota formatting shows — for unknown values and never fabricates a failure 0', () => {
  assert.equal(typeof api.formatQuotaPercent, 'function')
  assert.equal(api.formatQuotaPercent(null), '—')
  assert.equal(api.formatQuotaPercent(undefined), '—')
  assert.equal(api.formatQuotaPercent(Number.NaN), '—')
  assert.equal(api.formatQuotaPercent(0.988), '99%')
  // A real API zero is data and is preserved; a failure path never reaches this call.
  assert.equal(api.formatQuotaPercent(0), '0%')

  assert.equal(typeof api.quotaRows, 'function')
  const failed = api.quotaRows({ health: 'error', buckets: [], sampledAt: 0 }, 0)
  assert.equal(failed.length, 2)
  assert.deepEqual(failed.map((row) => row.percent), ['—', '—'])

  const ok = api.quotaRows({
    health: 'ok',
    sampledAt: 1796600000000,
    buckets: [
      { id: 'gemini-5h', window: '5h', remainingFraction: 1, resetAtMs: 1796603600000 },
      { id: 'gemini-weekly', window: 'weekly', remainingFraction: 0.5, resetAtMs: 1796607200000 }
    ]
  }, 1796600000000)
  assert.deepEqual(ok.map((row) => row.percent), ['100%', '50%'])
  assert.equal(ok[0].resetText, '1时0分')
})

test('pure view components survive missing data and render text, not markup', () => {
  const components = api.components || {}
  assert.equal(typeof components.StatusBar, 'function')
  const textOf = (node) => {
    if (node === null || node === undefined || node === false) return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join(' ')
    if (typeof node === 'object') {
      const props = node.props || {}
      return [textOf(props.label), textOf(props.value), textOf(node.children)].join(' ')
    }
    return ''
  }

  const bar = components.StatusBar({ run: { status: 'running', mode: 'default', usage: { used: 1, size: 4 } }, now: 0 })
  assert.match(textOf(bar), /运行中/)
  assert.match(textOf(bar), /25%/)
  assert.doesNotThrow(() => components.StatusBar({ run: null, now: 0 }))

  const quota = components.QuotaBar({ quota: { health: 'error', buckets: [], sampledAt: 0 }, now: 0 })
  assert.match(textOf(quota), /—/)

  assert.doesNotThrow(() =>
    components.ToolRow({
      tool: {
        key: 'c1',
        callId: 'c1',
        name: 'run_command',
        kind: 'execute',
        status: 'completed',
        command: { argv0: 'agy', argc: 2, hash: 'abcdef123456' },
        file: null,
        locations: [],
        redactions: []
      },
      open: true,
      rowKey: 'c1',
      onToggle: () => undefined
    })
  )
  assert.doesNotThrow(() => components.MessageStream({ blocks: [] }))
  assert.doesNotThrow(() => components.RunTabs({ runs: [{}], activeRunId: '' }))
  assert.doesNotThrow(() => components.StateBox({ title: '空', hint: '无' }))
})

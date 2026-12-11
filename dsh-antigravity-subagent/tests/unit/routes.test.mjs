/**
 * Tooling B unit tests — host routes (contract §4) + the `antigravity_live` tool.
 *
 * These tests never spawn `agy`, never touch a real web server and never read the
 * real run store: a fake ctx captures what `apply()` registers, and the fake
 * store / quota probe / runner are injected through the plugin's dependency
 * seam. That keeps the route contract testable while Tooling A's
 * `lib/runs/store.mjs` and `lib/live/runner.mjs` land in parallel — and keeps the
 * suite free of model quota.
 *
 * Contracts asserted here:
 *  - GET /antigravity/runs → 200 `{ok, runs}` from `store.list()`;
 *  - GET /antigravity/runs/:id?after=N → 200 `{ok, run, events, firstSeq, lastSeq, gap, dropped}`
 *    and `after` is passed to `store.since()`;
 *  - unknown run → 404; `after` non-numeric → 400;
 *  - POST /antigravity/runs/:id/cancel needs `X-DSH-Action: cancel` (405 otherwise),
 *    returns `{ok, accepted}`, is idempotent, and writes the in-memory audit row;
 *  - every other method → 405 with an `Allow` header;
 *  - GET /antigravity/quota → 200 from the injected probe, `buckets: []` on failure;
 *  - unknown `/antigravity/*` paths answer JSON 404 instead of falling into the SPA;
 *  - the plugin loads and registers tools/tool routes with no webServer and with no
 *    eager `lib/` import, so the still-missing loader modules cannot break loading.
 *
 * Run from dsh-antigravity-subagent/: `node --test tests/unit/routes.test.mjs`
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { apply } from '../../index.js'

const NOW = 1_796_600_000_000

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

function createFakeStore(overrides = {}) {
  const runs = new Map([
    [
      'run-1',
      {
        runId: 'run-1',
        acpSessionId: 'sess-1',
        title: 'review the diff',
        status: 'running',
        mode: 'default',
        model: 'gemini-4-hydrogen-high',
        workspace: 'E:\\ws',
        usage: { used: 120, size: 1000 },
        createdAt: NOW - 5_000,
        updatedAt: NOW,
        lastSeq: 7,
        counters: { toolCalls: 1, messages: 2, thoughts: 0 },
      },
    ],
    [
      'run-2',
      {
        runId: 'run-2',
        acpSessionId: 'sess-2',
        title: 'ended run',
        status: 'ended',
        mode: 'default',
        model: 'gemini-4-hydrogen-high',
        workspace: 'E:\\ws',
        usage: null,
        createdAt: NOW - 60_000,
        updatedAt: NOW - 30_000,
        lastSeq: 3,
        counters: { toolCalls: 0, messages: 1, thoughts: 0 },
        endedAt: NOW - 30_000,
      },
    ],
  ])

  const calls = { list: 0, since: [], cancel: [] }
  const events = [
    { seq: 1, t: NOW - 900, kind: 'message', text: 'hello' },
    { seq: 2, t: NOW - 800, kind: 'thought', text: 'thinking' },
    { seq: 7, t: NOW - 100, kind: 'tool_call', callId: 'c1', status: 'completed' },
  ]

  const store = {
    calls,
    runs,
    list() {
      calls.list += 1
      return [...runs.values()].map(({ runId, status, title, lastSeq }) => ({ runId, status, title, lastSeq }))
    },
    get(runId) {
      return runs.get(runId) ?? null
    },
    since(runId, after, limit = 500) {
      calls.since.push({ runId, after, limit })
      const visible = events.filter((event) => event.seq > after)
      return {
        events: visible,
        firstSeq: visible.length > 0 ? visible[0].seq : null,
        lastSeq: 7,
        gap: false,
        dropped: 0,
      }
    },
    cancel(runId) {
      calls.cancel.push(runId)
      const run = runs.get(runId)
      if (!run) return { ok: false, accepted: false }
      const already = run.status === 'cancelled' || run.status === 'ended'
      run.status = 'cancelled'
      return { ok: true, accepted: !already }
    },
    dispose() {},
  }

  return Object.assign(store, overrides)
}

function createFakeQuota(sample = {}) {
  const calls = { get: 0 }
  return {
    calls,
    async get() {
      calls.get += 1
      return {
        health: 'ok',
        buckets: [
          {
            id: 'gemini-5h',
            name: 'Five Hour Limit Remaining',
            window: '5h',
            group: 'Gemini Models',
            remainingFraction: 0.75,
            resetAt: '2026-12-11T09:00:00.000Z',
            resetAtMs: Date.parse('2026-12-11T09:00:00Z'),
          },
        ],
        sampledAt: NOW,
        cached: false,
        ageMs: 0,
        ...sample,
      }
    },
  }
}

function createFakeRunner() {
  const starts = []
  return {
    starts,
    async start(args) {
      starts.push(args)
      return { runId: 'run-9', done: Promise.resolve({ status: 'ended', stopReason: 'end_turn' }) }
    },
    cancel() {
      return { ok: true }
    },
    dispose() {},
    activeCount() {
      return starts.length
    },
  }
}

function createFakeAudit() {
  const entries = []
  return {
    entries,
    record(entry) {
      entries.push(entry)
    },
  }
}

function createRes() {
  const res = {
    statusCode: 200,
    headers: {},
    chunks: [],
    headersSent: false,
    writableEnded: false,
    setHeader(name, value) {
      res.headers[String(name).toLowerCase()] = value
    },
    writeHead(status, headers) {
      res.statusCode = status
      res.headersSent = true
      for (const [key, value] of Object.entries(headers ?? {})) {
        res.headers[key.toLowerCase()] = value
      }
      return res
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) {
        res.chunks.push(typeof chunk === 'string' ? chunk : String(chunk))
      }
      res.writableEnded = true
    },
  }
  return res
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

function createHarness(options = {}) {
  const { withWebServer = true, withInject = true } = options
  // `undefined` here is meaningful: passing store/quotaProbe/runner as undefined
  // is how a test asks for the plugin's own lazy loading instead of a fake.
  const store = 'store' in options ? options.store : createFakeStore()
  const quotaProbe = 'quotaProbe' in options ? options.quotaProbe : createFakeQuota()
  const runner =
    'runner' in options
      ? options.runner
      : 'runnerFactory' in options
        ? undefined
        : createFakeRunner()
  const { runnerFactory } = options
  const audit = options.audit ?? createFakeAudit()

  const routes = []
  const tools = []
  const disposers = []

  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return () => {}
    },
    tools: {
      register(tool) {
        tools.push(tool)
        return () => {
          const index = tools.indexOf(tool)
          if (index >= 0) tools.splice(index, 1)
        }
      },
    },
  }

  if (withWebServer) {
    ctx.webServer = {
      register(route) {
        assert.equal(typeof route.handler, 'function', 'route.handler must be a native (req, res) handler')
        const duplicate = routes.some((known) => known.kind === route.kind && known.path === route.path)
        assert.equal(duplicate, false, `duplicate route (${route.kind}, ${route.path})`)
        routes.push(route)
        return () => {
          const index = routes.indexOf(route)
          if (index >= 0) routes.splice(index, 1)
        }
      },
    }
  }

  if (withInject) {
    ctx.inject = (services, callback) => {
      assert.deepEqual(services, ['webServer'])
      callback(ctx)
      return () => {}
    }
  }

  apply(ctx, { store, quotaProbe, runner, runnerFactory, audit })

  async function request({ method = 'GET', path: target = '/', headers = {} } = {}) {
    const { pathname } = new URL(target, 'http://dsh.invalid')
    const route = matchRoute(routes, pathname)
    assert.ok(
      route,
      `no route matched ${method} ${pathname}; registered: ${routes.map((r) => `${r.kind} ${r.path}`).join(', ')}`,
    )
    const res = createRes()
    await route.handler({ method, url: target, headers }, res)
    const text = res.chunks.join('')
    return {
      status: res.statusCode,
      headers: res.headers,
      text,
      body: text.length > 0 ? JSON.parse(text) : null,
    }
  }

  return {
    ctx,
    routes,
    tools,
    audit,
    store,
    quotaProbe,
    runner,
    request,
    tool(name) {
      return tools.find((registered) => registered.name === name)
    },
    dispose() {
      for (const dispose of disposers.reverse()) {
        try {
          dispose()
        } catch {
          /* unload best effort */
        }
      }
    },
  }
}

// ---------------------------------------------------------------------------
// GET /antigravity/runs
// ---------------------------------------------------------------------------

test('GET /antigravity/runs returns the store projection as JSON', async () => {
  const harness = createHarness()
  const response = await harness.request({ path: '/antigravity/runs' })

  assert.equal(response.status, 200)
  assert.equal(response.body.ok, true)
  assert.deepEqual(response.body.runs, [
    { runId: 'run-1', status: 'running', title: 'review the diff', lastSeq: 7 },
    { runId: 'run-2', status: 'ended', title: 'ended run', lastSeq: 3 },
  ])
  assert.match(response.headers['content-type'], /^application\/json/)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(harness.store.calls.list, 1)
})

// ---------------------------------------------------------------------------
// GET /antigravity/runs/:id?after=N
// ---------------------------------------------------------------------------

test('GET /antigravity/runs/:id passes after to store.since and returns the page', async () => {
  const harness = createHarness()
  const response = await harness.request({ path: '/antigravity/runs/run-1?after=2' })

  assert.equal(response.status, 200)
  assert.equal(response.body.ok, true)
  assert.equal(response.body.run.runId, 'run-1')
  assert.deepEqual(response.body.events.map((event) => event.seq), [7])
  assert.equal(response.body.firstSeq, 7)
  assert.equal(response.body.lastSeq, 7)
  assert.equal(response.body.gap, false)
  assert.equal(response.body.dropped, 0)
  assert.deepEqual(harness.store.calls.since.at(-1), { runId: 'run-1', after: 2, limit: 500 })
})

test('GET /antigravity/runs/:id without after starts from seq 0', async () => {
  const harness = createHarness()
  const response = await harness.request({ path: '/antigravity/runs/run-1' })

  assert.equal(response.status, 200)
  assert.equal(harness.store.calls.since.at(-1).after, 0)
  assert.deepEqual(response.body.events.map((event) => event.seq), [1, 2, 7])
})

test('GET /antigravity/runs/:id for an unknown run answers 404 with a fixable hint', async () => {
  const harness = createHarness()
  const response = await harness.request({ path: '/antigravity/runs/does-not-exist', method: 'GET' })

  assert.equal(response.status, 404)
  assert.equal(response.body.ok, false)
  assert.equal(response.body.error.code, 'run_not_found')
  assert.match(response.body.error.message, /does-not-exist/)
  assert.ok(response.body.error.hint, 'a 404 must tell the caller what to do next')
  assert.doesNotMatch(JSON.stringify(response.body), /\n\s+at /, 'no raw stack traces on the wire')
})

test('GET /antigravity/runs/:id rejects a non-numeric after with 400', async () => {
  const harness = createHarness()
  for (const raw of ['abc', '-1', '1.5', '1e3', ' ']) {
    const response = await harness.request({
      path: `/antigravity/runs/run-1?after=${encodeURIComponent(raw)}`,
    })
    assert.equal(response.status, 400, `after=${JSON.stringify(raw)} must be 400`)
    assert.equal(response.body.ok, false)
    assert.equal(response.body.error.code, 'invalid_after')
    assert.ok(response.body.error.hint)
  }
  assert.equal(harness.store.calls.since.length, 0, 'a bad cursor must not reach the store')
})

// ---------------------------------------------------------------------------
// POST /antigravity/runs/:id/cancel
// ---------------------------------------------------------------------------

test('POST cancel without X-DSH-Action answers 405 and does not cancel', async () => {
  const harness = createHarness()
  const response = await harness.request({
    method: 'POST',
    path: '/antigravity/runs/run-1/cancel',
    headers: {},
  })

  assert.equal(response.status, 405)
  assert.equal(response.headers.allow, 'POST')
  assert.equal(response.body.ok, false)
  assert.equal(response.body.error.code, 'missing_action_header')
  assert.match(response.body.error.message, /X-DSH-Action/)
  assert.ok(response.body.error.hint)
  assert.deepEqual(harness.store.calls.cancel, [])
  assert.deepEqual(harness.audit.entries, [])
})

test('POST cancel with X-DSH-Action: cancel accepts, is idempotent, and audits', async () => {
  const harness = createHarness()
  const first = await harness.request({
    method: 'POST',
    path: '/antigravity/runs/run-1/cancel',
    headers: { 'x-dsh-action': 'cancel' },
  })

  assert.equal(first.status, 200)
  assert.deepEqual(first.body, { ok: true, accepted: true })
  assert.deepEqual(harness.store.calls.cancel, ['run-1'])
  assert.equal(harness.audit.entries.length, 1)
  assert.deepEqual(
    { action: harness.audit.entries[0].action, runId: harness.audit.entries[0].runId, actor: harness.audit.entries[0].actor },
    { action: 'cancel', runId: 'run-1', actor: 'ui' },
  )
  assert.equal(typeof harness.audit.entries[0].ts, 'number')
  assert.equal(
    'prompt' in harness.audit.entries[0],
    false,
    'the audit log must never carry prompt text',
  )

  const second = await harness.request({
    method: 'POST',
    path: '/antigravity/runs/run-1/cancel',
    headers: { 'X-DSH-Action': 'CANCEL' },
  })
  assert.equal(second.status, 200)
  assert.deepEqual(second.body, { ok: true, accepted: false })
  assert.equal(harness.audit.entries.length, 2)
})

test('POST cancel for an unknown run answers 404, not 200', async () => {
  const harness = createHarness()
  const response = await harness.request({
    method: 'POST',
    path: '/antigravity/runs/nope/cancel',
    headers: { 'x-dsh-action': 'cancel' },
  })

  assert.equal(response.status, 404)
  assert.equal(response.body.error.code, 'run_not_found')
  assert.deepEqual(harness.store.calls.cancel, [])
  assert.deepEqual(harness.audit.entries, [])
})

// ---------------------------------------------------------------------------
// Method gating
// ---------------------------------------------------------------------------

test('every other method on the read routes answers 405 with an Allow header', async () => {
  const harness = createHarness()
  const cases = [
    { method: 'PUT', path: '/antigravity/runs', allow: 'GET' },
    { method: 'DELETE', path: '/antigravity/runs', allow: 'GET' },
    { method: 'OPTIONS', path: '/antigravity/runs', allow: 'GET' },
    { method: 'POST', path: '/antigravity/runs/run-1', allow: 'GET' },
    { method: 'DELETE', path: '/antigravity/runs/run-1', allow: 'GET' },
    { method: 'GET', path: '/antigravity/runs/run-1/cancel', allow: 'POST' },
    { method: 'POST', path: '/antigravity/quota', allow: 'GET' },
  ]
  for (const { method, path: target, allow } of cases) {
    const response = await harness.request({ method, path: target })
    assert.equal(response.status, 405, `${method} ${target} must be 405`)
    assert.equal(response.headers.allow, allow, `${method} ${target} must advertise Allow: ${allow}`)
    assert.equal(response.body.error.code, 'method_not_allowed')
  }
})

// ---------------------------------------------------------------------------
// GET /antigravity/quota
// ---------------------------------------------------------------------------

test('GET /antigravity/quota serves the injected probe sample', async () => {
  const harness = createHarness()
  const response = await harness.request({ path: '/antigravity/quota' })

  assert.equal(response.status, 200)
  assert.equal(response.body.ok, true)
  assert.equal(response.body.health, 'ok')
  assert.equal(response.body.sampledAt, NOW)
  assert.equal(response.body.buckets.length, 1)
  assert.equal(response.body.buckets[0].remainingFraction, 0.75)
  assert.equal(harness.quotaProbe.calls.get, 1)
})

test('a failed quota sample keeps 200, drops ok, and never invents a bucket', async () => {
  const harness = createHarness({
    quotaProbe: createFakeQuota({
      health: 'unauth',
      buckets: [],
      cached: false,
      error: { code: 'auth_required', excerpt: 'Please sign in to continue.' },
    }),
  })
  const response = await harness.request({ path: '/antigravity/quota' })

  assert.equal(response.status, 200)
  assert.equal(response.body.ok, false)
  assert.equal(response.body.health, 'unauth')
  assert.deepEqual(response.body.buckets, [])
  assert.equal(response.body.error.code, 'auth_required')
})

// ---------------------------------------------------------------------------
// Namespace honesty + degradation
// ---------------------------------------------------------------------------

test('an unknown /antigravity path answers JSON 404 instead of the SPA fallback', async () => {
  const harness = createHarness()
  const response = await harness.request({ path: '/antigravity/not-a-route' })

  assert.equal(response.status, 404)
  assert.match(response.headers['content-type'], /^application\/json/)
  assert.equal(response.body.error.code, 'unknown_endpoint')
  assert.match(response.body.error.hint, /\/antigravity\/runs/)
})

test('a store failure becomes 500 JSON with a hint, never a thrown stack', async () => {
  const harness = createHarness({
    store: createFakeStore({
      list() {
        throw new Error('store exploded at store.mjs:42:1')
      },
    }),
  })
  const response = await harness.request({ path: '/antigravity/runs' })

  assert.equal(response.status, 500)
  assert.equal(response.body.ok, false)
  assert.equal(response.body.error.code, 'internal_error')
  assert.ok(response.body.error.hint)
  assert.doesNotMatch(JSON.stringify(response.body), /\n\s+at /)
})

test('apply() loads with no webServer at all and still registers the tools', () => {
  const harness = createHarness({ withWebServer: false, withInject: false })

  assert.equal(harness.routes.length, 0)
  assert.deepEqual(
    harness.tools.map((tool) => tool.name).sort(),
    ['antigravity_doctor', 'antigravity_live'],
  )
  assert.doesNotThrow(() => harness.dispose())
})

test('routes are registered before any lib/ dependency is imported (lazy load)', () => {
  // No store/quotaProbe/runner injected: apply() must stay synchronous and must
  // not import the (currently missing) Tooling A modules just to register routes.
  const harness = createHarness({ store: undefined, quotaProbe: undefined, runner: undefined })

  assert.equal(harness.routes.length >= 3, true, `expected >= 3 routes, got ${harness.routes.length}`)
  const paths = harness.routes.map((route) => `${route.kind} ${route.path}`)
  assert.ok(paths.includes('exact /antigravity/quota'), paths.join(', '))
  assert.ok(paths.includes('prefix /antigravity/runs'), paths.join(', '))
})

// ---------------------------------------------------------------------------
// antigravity_live tool
// ---------------------------------------------------------------------------

test('antigravity_live advertises the read-only, panel-visible contract', () => {
  const harness = createHarness()
  const tool = harness.tool('antigravity_live')

  assert.ok(tool, 'antigravity_live was not registered')
  assert.match(tool.description, /面板可见/)
  assert.match(tool.description, /只读/)
  assert.match(tool.description, /默认拒绝写/)
  assert.deepEqual(tool.parameters.required, ['prompt'])
  assert.equal(tool.parameters.additionalProperties, false)
  assert.ok(tool.parameters.properties.prompt)
  assert.ok(tool.parameters.properties.cwd)
  assert.equal(typeof tool.output.render, 'function')
})

test('antigravity_live starts a run and returns {ok, runId}', async () => {
  const harness = createHarness()
  const tool = harness.tool('antigravity_live')
  const cwd = os.tmpdir()

  const result = await tool.execute({ prompt: 'review the diff read-only', cwd }, {})

  assert.deepEqual(result, { ok: true, runId: 'run-9' })
  assert.equal(harness.runner.starts.length, 1)
  assert.equal(harness.runner.starts[0].prompt, 'review the diff read-only')
  assert.equal(harness.runner.starts[0].cwd, cwd)
  assert.equal(harness.runner.starts[0].permission, undefined, 'permission is pinned by the plugin, not the caller')
})

test('antigravity_live rejects an empty prompt and a non-directory cwd with actionable errors', async () => {
  const harness = createHarness()
  const tool = harness.tool('antigravity_live')

  const empty = await tool.execute({ prompt: '   ' }, {})
  assert.equal(empty.ok, false)
  assert.equal(empty.error.code, 'invalid_prompt')
  assert.ok(empty.error.hint)

  const relative = await tool.execute({ prompt: 'x', cwd: 'relative/dir' }, {})
  assert.equal(relative.ok, false)
  assert.equal(relative.error.code, 'invalid_cwd')
  assert.match(relative.error.message, /absolute/)

  const missing = await tool.execute({ prompt: 'x', cwd: path.join(os.tmpdir(), `missing-${NOW}`) }, {})
  assert.equal(missing.ok, false)
  assert.equal(missing.error.code, 'invalid_cwd')

  const notDir = path.join(os.tmpdir(), `file-${NOW}.txt`)
  fs.writeFileSync(notDir, 'x', 'utf8')
  try {
    const fileTarget = await tool.execute({ prompt: 'x', cwd: notDir }, {})
    assert.equal(fileTarget.ok, false)
    assert.equal(fileTarget.error.code, 'invalid_cwd')
  } finally {
    fs.rmSync(notDir, { force: true })
  }

  assert.deepEqual(harness.runner.starts, [], 'validation must happen before starting a run')
})

test('antigravity_live maps a runner that cannot start to {ok:false} instead of throwing', async () => {
  const harness = createHarness({
    runnerFactory: async () => {
      throw new Error('spawn agy ENOENT: agy not found on PATH')
    },
  })
  const tool = harness.tool('antigravity_live')

  const result = await tool.execute({ prompt: 'review' }, {})

  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'runner_unavailable')
  assert.match(result.error.message, /agy/)
  assert.ok(result.error.hint)
})

test('antigravity_live render projects the canonical value as JSON text', () => {
  const harness = createHarness()
  const tool = harness.tool('antigravity_live')

  const rendered = tool.output.render({ prompt: 'x' }, { ok: true, runId: 'run-9' })
  assert.equal(Array.isArray(rendered), true)
  assert.equal(rendered[0].type, 'text')
  assert.match(rendered[0].text, /run-9/)
})

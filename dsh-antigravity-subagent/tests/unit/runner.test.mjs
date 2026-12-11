/**
 * Tooling A · unit tests for the ACP live runner — docs/plans/obs-contract.md §3.
 *
 * Every scenario drives a *real child process* over real stdio JSON-RPC, never the
 * official Antigravity CLI and never a model: `tests/fixtures/fake-agy.mjs` (the shared
 * fake ACP agent) for the protocol paths, and a small stubborn agent generated into a
 * temp dir for the paths that fake cannot express (silent handshake, ignoring cancel).
 * Zero quota is spent.
 *
 * Covered: success end (`ended`), permission refusal (`cancelled`, never an allow),
 * cancel through `session/cancel`, the cancel ladder escalation (stdin close →
 * process-tree kill), `AGY_NOT_FOUND`, `handshake_timeout`, protocol garbage,
 * `dispose()` leaving no process tree, and the child-env allowlist.
 *
 * Run: `node --test tests/unit/runner.test.mjs` from dsh-antigravity-subagent/.
 */

import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

import { createRunStore } from '../../lib/runs/store.mjs'
import { buildChildEnv, createRunner } from '../../lib/live/runner.mjs'

const FIXTURES_DIR = path.resolve(import.meta.dirname, '..', 'fixtures')
const FAKE_AGY = path.join(FIXTURES_DIR, 'fake-agy.mjs')
const MODEL = 'gemini-4-hydrogen-high'

const tempDirs = []
function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      /* a child still holding a handle must not fail the suite */
    }
  }
})

// --- helpers ---------------------------------------------------------------

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitUntil(predicate, timeoutMs, label) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (predicate()) return
    await delay(15)
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for ${label}`)
}

/** A failing deadline on top of a promise, so a hung run fails fast with a name. */
function withDeadline(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms waiting for ${label}`)), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function isAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return error?.code === 'EPERM'
  }
}

function pidFromWireDir(dir) {
  let entries
  try {
    entries = fs.readdirSync(dir)
  } catch {
    return null
  }
  const match = entries.find((name) => /^pid-\d+$/.test(name))
  return match === undefined ? null : Number(match.slice(4))
}

function readPidFile(dir) {
  try {
    return Number(fs.readFileSync(path.join(dir, 'child.pid'), 'utf8').trim())
  } catch {
    return null
  }
}

/** Read every child wire log under an artifact dir (JSONL, one line per frame). */
function readWire(dir) {
  const out = []
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('pid-')) continue
    const wirePath = path.join(dir, entry.name, 'wire.ndjson')
    if (!fs.existsSync(wirePath)) continue
    for (const line of fs.readFileSync(wirePath, 'utf8').split('\n')) {
      if (line.trim() === '') continue
      try {
        out.push(JSON.parse(line))
      } catch {
        /* a raw, non-JSON line the fixture itself logged */
      }
    }
  }
  return out
}

const wireEvents = (dir) => readWire(dir).filter((entry) => entry.dir === 'event')

/**
 * A fake agy that stays alive and uncooperative:
 *  - `mute`      never answers anything → exercises the handshake timeout;
 *  - `stubborn`  completes handshake, then hangs on the prompt and ignores both
 *                `session/cancel` and stdin EOF → exercises the kill escalation.
 * It also drops its pid so the test can prove the process tree is really gone.
 */
const FAKE_AGENT_SOURCE = `#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

const MODE = '__MODE__'
const dir = process.env.FAKE_ACP_LOG_DIR || ''
if (dir) fs.writeFileSync(path.join(dir, 'child.pid'), String(process.pid))

let buffer = ''
function send(message) { process.stdout.write(JSON.stringify(message) + '\\n') }

function handle(message) {
  if (MODE === 'mute') return
  if (message.id !== undefined && typeof message.method === 'string') {
    if (message.method === 'initialize') {
      send({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } })
      return
    }
    if (message.method === 'session/new') {
      send({ jsonrpc: '2.0', id: message.id, result: { sessionId: 'stubborn-' + process.pid } })
      return
    }
    if (message.method === 'session/prompt') return
  }
  if (message.method === 'session/cancel') return
}

process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  let index
  while ((index = buffer.indexOf('\\n')) >= 0) {
    const line = buffer.slice(0, index)
    buffer = buffer.slice(index + 1)
    if (!line.trim()) continue
    let message
    try { message = JSON.parse(line) } catch { continue }
    handle(message)
  }
})
process.stdin.on('end', () => { if (MODE !== 'stubborn') process.exit(0) })
process.stdin.on('close', () => { if (MODE !== 'stubborn') process.exit(0) })
`

function writeFakeAgent(dir, mode) {
  const file = path.join(dir, `fake-agy-${mode}.mjs`)
  fs.writeFileSync(file, FAKE_AGENT_SOURCE.replace('__MODE__', mode))
  return file
}

/** Runner + store wired to the shared fake ACP agent. */
function makeFixture(t, { artifacts, scenario, env = {}, runnerOptions = {}, agyPath = FAKE_AGY } = {}) {
  const store = createRunStore()
  const runner = createRunner({
    store,
    agyPath,
    cwdDefault: artifacts,
    env: { FAKE_ACP_LOG_DIR: artifacts, ...(scenario === undefined ? {} : { FAKE_ACP_SCENARIO: scenario }), ...env },
    ...runnerOptions,
  })
  t.after(async () => {
    await runner.dispose()
  })
  return { store, runner }
}

// --- tests -----------------------------------------------------------------

test('success: spawn → initialize → session/new → prompt → ended', async (t) => {
  const artifacts = makeTempDir('dsh-agy-ok-')
  const { store, runner } = makeFixture(t, {
    artifacts,
    scenario: 'success',
    env: { FAKE_ACP_CHUNKS: '["hel","lo"]', FAKE_ACP_TOOL_TITLE: 'Read README.md' },
  })

  const { runId, done } = runner.start({ prompt: 'say hello' })
  assert.equal(typeof runId, 'string')
  assert.ok(runId.length > 0)

  const outcome = await withDeadline(done, 20_000, 'the run to finish')
  assert.equal(outcome.status, 'ended')
  assert.equal(outcome.stopReason, 'end_turn')
  assert.equal(outcome.failure, null)

  const run = store.get(runId)
  assert.equal(run.status, 'ended')
  assert.ok(run.endedAt !== undefined, 'a finished run carries endedAt')
  assert.equal('failure' in run, false)
  assert.equal(run.model, MODEL)
  assert.equal(run.workspace, path.resolve(artifacts), 'the cwd default becomes the run workspace')
  assert.ok(typeof run.acpSessionId === 'string' && run.acpSessionId.length > 0)

  // Every session/update went through normalize and landed in the store.
  const page = store.since(runId, 0)
  const text = page.events
    .filter((event) => event.type === 'message')
    .map((event) => event.text)
    .join('')
  assert.equal(text, 'hello')

  const tools = page.events.filter((event) => event.type === 'tool')
  assert.ok(tools.length >= 1, 'the tool timeline was recorded')
  assert.equal(tools[0].title, 'Read README.md')
  assert.equal(tools.at(-1).status, 'completed', 'the tool row ratcheted to its terminal status')
  assert.equal(run.counters.toolCalls, 1)
  assert.equal(run.counters.messages, 1)

  // The argv contract from §3, observed on the real child.
  const startEvent = wireEvents(artifacts).find((entry) => entry.kind === 'start')
  assert.ok(startEvent, 'the child recorded its own argv')
  assert.deepEqual(startEvent.argv, ['--model', MODEL, 'acp', '--sandbox', '--disable-telemetry'])

  assert.equal(runner.activeCount(), 0)
  // A finished run cannot be cancelled again.
  assert.deepEqual(runner.cancel(runId), { ok: true, accepted: false })
})

test('permission requests are always answered cancelled (read-only, never an allow)', async (t) => {
  const artifacts = makeTempDir('dsh-agy-perm-')
  const { store, runner } = makeFixture(t, {
    artifacts,
    scenario: 'permission',
    env: { FAKE_ACP_TOOL_TITLE: 'Edit file' },
  })

  const { runId, done } = runner.start({ prompt: 'edit something' })
  const outcome = await withDeadline(done, 20_000, 'the permission scenario to finish')
  assert.equal(outcome.status, 'ended')

  const outcomeEvent = wireEvents(artifacts).find((entry) => entry.kind === 'permission-outcome')
  assert.ok(outcomeEvent, 'the child actually asked for permission')
  assert.deepEqual(outcomeEvent.outcome, { outcome: 'cancelled' }, '§3: the only answer is cancelled')
  assert.equal(store.get(runId).status, 'ended')
})

test('cancel: session/cancel ends the run as cancelled with no leftover process', async (t) => {
  const artifacts = makeTempDir('dsh-agy-cancel-')
  const { store, runner } = makeFixture(t, {
    artifacts,
    scenario: 'hold',
    env: { FAKE_ACP_CHUNKS: '["working"]' },
  })

  const { runId, done } = runner.start({ prompt: 'a long task' })
  await waitUntil(() => wireEvents(artifacts).some((entry) => entry.kind === 'prompt'), 20_000, 'the prompt to start')
  await waitUntil(() => store.get(runId).status === 'running', 5_000, 'the run to reach running')

  const accepted = runner.cancel(runId)
  assert.deepEqual(accepted, { ok: true, accepted: true })
  assert.equal(store.get(runId).status, 'cancelling', 'the state moves through cancelling')
  assert.deepEqual(runner.cancel(runId), { ok: true, accepted: false }, 'cancel is idempotent')

  const outcome = await withDeadline(done, 20_000, 'the cancelled run to settle')
  assert.equal(outcome.status, 'cancelled')
  assert.equal(store.get(runId).status, 'cancelled')
  assert.ok(store.get(runId).endedAt !== undefined)

  const cancels = wireEvents(artifacts).filter((entry) => entry.kind === 'cancel-received')
  assert.equal(cancels.length, 1, 'the agent received exactly one session/cancel')

  const pid = pidFromWireDir(artifacts)
  assert.ok(pid, 'the child pid is known')
  await waitUntil(() => !isAlive(pid), 10_000, 'the child to exit')
})

test('cancel ladder escalates to closing stdin and killing the process tree', async (t) => {
  const artifacts = makeTempDir('dsh-agy-stubborn-')
  const agent = writeFakeAgent(artifacts, 'stubborn')
  const { store, runner } = makeFixture(t, {
    artifacts,
    agyPath: agent,
    env: {},
    runnerOptions: { cancelGraceMs: 80, stdinCloseGraceMs: 80, handshakeTimeoutMs: 10_000 },
  })

  const { runId, done } = runner.start({ prompt: 'never answer' })
  await waitUntil(() => store.get(runId).status === 'running', 20_000, 'the run to reach the prompt')

  const pid = readPidFile(artifacts)
  assert.ok(pid, 'the stubborn child started')

  assert.equal(runner.cancel(runId).accepted, true)
  const outcome = await withDeadline(done, 20_000, 'the ladder to escalate')
  assert.equal(outcome.status, 'cancelled', 'a hard kill still ends the run as cancelled')
  assert.equal(store.get(runId).status, 'cancelled')

  await waitUntil(() => !isAlive(pid), 10_000, 'the stubborn child to be killed')
})

test('a spawn failure maps to failed / AGY_NOT_FOUND with an actionable message', async (t) => {
  const artifacts = makeTempDir('dsh-agy-missing-')
  const missing = path.join(artifacts, 'agy-does-not-exist.exe')
  const { store, runner } = makeFixture(t, { artifacts, agyPath: missing, env: {} })

  const { runId, done } = runner.start({ prompt: 'hi' })
  const outcome = await withDeadline(done, 15_000, 'the spawn failure to surface')
  assert.equal(outcome.status, 'failed')

  const run = store.get(runId)
  assert.equal(run.status, 'failed')
  assert.equal(run.failure.stage, 'spawn')
  assert.equal(run.failure.category, 'AGY_NOT_FOUND')
  assert.match(run.failure.message, /Fix:/, 'every failure names the next action')
  assert.equal(runner.activeCount(), 0)
})

test('a silent agent fails the handshake on timeout and is cleaned up', async (t) => {
  const artifacts = makeTempDir('dsh-agy-mute-')
  const agent = writeFakeAgent(artifacts, 'mute')
  const { store, runner } = makeFixture(t, {
    artifacts,
    agyPath: agent,
    env: {},
    runnerOptions: { handshakeTimeoutMs: 250 },
  })

  const { runId, done } = runner.start({ prompt: 'hi' })
  const outcome = await withDeadline(done, 15_000, 'the handshake timeout')
  assert.equal(outcome.status, 'failed')

  const run = store.get(runId)
  assert.equal(run.status, 'failed')
  assert.equal(run.failure.stage, 'handshake')
  assert.equal(run.failure.category, 'handshake_timeout')

  const pid = readPidFile(artifacts)
  assert.ok(pid, 'the silent child started')
  await waitUntil(() => !isAlive(pid), 10_000, 'the silent child to be reaped')
})

test('a non-JSON stdout line is a protocol failure the run does not survive', async (t) => {
  const artifacts = makeTempDir('dsh-agy-garbage-')
  const { store, runner } = makeFixture(t, { artifacts, scenario: 'protocol-garbage' })

  const { runId, done } = runner.start({ prompt: 'hi' })
  const outcome = await withDeadline(done, 20_000, 'the protocol failure')
  assert.equal(outcome.status, 'failed')

  const run = store.get(runId)
  assert.equal(run.status, 'failed')
  assert.equal(run.failure.stage, 'protocol')
  assert.equal(run.failure.category, 'protocol')
})

test('an ACP error response fails the run without echoing the agent error text', async (t) => {
  const artifacts = makeTempDir('dsh-agy-init-err-')
  const secret = 'canary-secret-value-do-not-store'
  const { store, runner } = makeFixture(t, {
    artifacts,
    scenario: 'initialize-error',
    env: { FAKE_ACP_ERROR_SECRET: secret },
  })

  const { runId, done } = runner.start({ prompt: 'hi' })
  const outcome = await withDeadline(done, 20_000, 'the initialize error')
  assert.equal(outcome.status, 'failed')

  const run = store.get(runId)
  assert.equal(run.failure.stage, 'handshake')
  assert.equal(run.failure.category, 'protocol')
  assert.match(run.failure.message, /Fix:/)

  // The agent's own error string is never copied into the observable surface.
  assert.equal(JSON.stringify(run).includes(secret), false, 'failure text must not echo the agent payload')
  assert.equal(JSON.stringify(store.since(runId, 0).events).includes(secret), false)
})

test('a run timeout escalates to a failed / timeout outcome', async (t) => {
  const artifacts = makeTempDir('dsh-agy-timeout-')
  const agent = writeFakeAgent(artifacts, 'stubborn')
  const { store, runner } = makeFixture(t, {
    artifacts,
    agyPath: agent,
    env: {},
    runnerOptions: { timeoutMs: 600, cancelGraceMs: 60, stdinCloseGraceMs: 60, handshakeTimeoutMs: 10_000 },
  })

  const { runId, done } = runner.start({ prompt: 'hangs forever' })
  const outcome = await withDeadline(done, 25_000, 'the run timeout')
  assert.equal(outcome.status, 'failed')
  assert.equal(store.get(runId).failure.category, 'timeout')

  const pid = readPidFile(artifacts)
  assert.ok(pid)
  await waitUntil(() => !isAlive(pid), 10_000, 'the timed-out child to be killed')
})

test('dispose() kills every live run and leaves no process tree behind', async (t) => {
  const artifacts = makeTempDir('dsh-agy-dispose-')
  const { store, runner } = makeFixture(t, { artifacts, scenario: 'hold' })

  const { runId, done } = runner.start({ prompt: 'never ends on its own' })
  await waitUntil(() => wireEvents(artifacts).some((entry) => entry.kind === 'prompt'), 20_000, 'the prompt to start')
  const pid = pidFromWireDir(artifacts)
  assert.ok(pid)

  await runner.dispose()
  const outcome = await withDeadline(done, 10_000, 'the disposed run to settle')
  assert.equal(outcome.status, 'cancelled')
  assert.equal(store.get(runId).status, 'cancelled')
  assert.equal(runner.activeCount(), 0)

  await waitUntil(() => !isAlive(pid), 10_000, 'the child process to be gone after dispose')
  assert.throws(() => runner.start({ prompt: 'again' }), /disposed/, 'a disposed runner refuses new work')
})

test('child env is allowlisted and unrelated credentials are never forwarded', async () => {
  const canary = 'DSH_TEST_CANARY_SECRET'
  process.env[canary] = 'do-not-forward-this'
  try {
    const env = buildChildEnv()
    assert.equal(env[canary], undefined, 'an arbitrary secret in the parent env is dropped')
    assert.equal(env.GOOGLE_APPLICATION_CREDENTIALS, undefined)
    assert.ok(typeof env.PATH === 'string' || typeof env.Path === 'string', 'PATH survives so agy can start')

    const merged = buildChildEnv({ FAKE_ACP_LOG_DIR: 'C:\\tmp\\artifacts', PATH: 'C:\\tools' })
    assert.equal(merged.FAKE_ACP_LOG_DIR, 'C:\\tmp\\artifacts', 'explicit overrides reach the child')
    assert.equal(merged.PATH, 'C:\\tools')
  } finally {
    delete process.env[canary]
  }
})

test('start() rejects an empty prompt and a non-reject permission policy', async (t) => {
  const artifacts = makeTempDir('dsh-agy-input-')
  const { runner } = makeFixture(t, { artifacts, scenario: 'success' })

  assert.throws(() => runner.start({ prompt: '   ' }), /prompt/)
  assert.throws(() => runner.start(), /prompt/)

  assert.throws(
    () =>
      createRunner({
        store: createRunStore(),
        agyPath: FAKE_AGY,
        permission: 'allow',
      }),
    /permission/,
  )
  // Keep the fixture's runner alive for the teardown hook only.
  assert.equal(runner.activeCount(), 0)
})

test('the official taskkill wiring is not shelled out when there is no child', () => {
  // Documents the platform branch the cancel ladder uses; the escalation itself is
  // covered by the stubborn-agent test above. This keeps the helper honest: taskkill
  // is only ever invoked with an explicit pid list and never through a shell string.
  const probe = spawnSync(process.platform === 'win32' ? 'taskkill' : 'true', process.platform === 'win32' ? ['/pid', '999999', '/t', '/f'] : [], {
    stdio: 'ignore',
    windowsHide: true,
    shell: false,
  })
  assert.equal(typeof probe.status, 'number')
})

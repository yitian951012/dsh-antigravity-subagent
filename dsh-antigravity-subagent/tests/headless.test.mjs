import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const root = path.resolve(import.meta.dirname, '..')
const script = path.join(root, 'scripts', 'agy-headless.mjs')
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-headless-test-'))

after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

const OK_SCHEMA = '{"type":"object","properties":{"ok":{"type":"boolean"}},"required":["ok"],"additionalProperties":false}'
const USAGE = '{"input_tokens":30,"output_tokens":12,"thinking_tokens":0,"cache_read_tokens":0,"total_tokens":42}'

/**
 * Write an offline fake `agy` (a Node script, never the real CLI) and a workspace.
 * The fake records argv, stdin and its environment so the adapter contract can be
 * asserted without consuming Antigravity quota.
 */
function makeFake(name, body) {
  const dir = path.join(tmpRoot, name)
  const out = path.join(dir, 'capture')
  const workspace = path.join(dir, 'workspace')
  fs.mkdirSync(out, { recursive: true })
  fs.mkdirSync(workspace, { recursive: true })

  const fake = path.join(dir, `fake-agy-${name}.mjs`)
  const source = [
    "import fs from 'node:fs'",
    `const OUT = ${JSON.stringify(out)}`,
    "const argv = process.argv.slice(2)",
    "fs.writeFileSync(OUT + '/argv.json', JSON.stringify(argv))",
    "fs.writeFileSync(OUT + '/env.json', JSON.stringify(process.env))",
    "let input = ''",
    "process.stdin.setEncoding('utf8')",
    "process.stdin.on('data', (chunk) => { input += chunk })",
    "process.stdin.on('end', () => {",
    "  fs.writeFileSync(OUT + '/stdin.txt', input)",
    `  ${body}`,
    "})"
  ].join('\n')
  fs.writeFileSync(fake, source, 'utf8')
  return { dir, out, workspace, fake }
}

function runAdapter(fake, args, extraEnv = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: fake.dir,
    env: { ...process.env, ...extraEnv, AGY_BIN: fake.fake },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true
  })
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function envelope(result) {
  assert.equal(typeof result.stdout, 'string', 'adapter wrote no stdout')
  const text = result.stdout.trim()
  assert.notEqual(text, '', `adapter wrote no JSON envelope (stderr: ${result.stderr})`)
  return JSON.parse(text)
}

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

async function waitForFile(file, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.fail(`timed out waiting for ${file}`)
}

async function waitForDeath(pid, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.equal(isAlive(pid), false, `fake agy process ${pid} survived the timeout`)
}

test('stream-json success: prompt via stdin, flags, schema, usage and scrubbed env', () => {
  const fake = makeFake('success', `
    console.log(JSON.stringify({ event: 'init', conversation_id: 'conv-success', init: { cwd: process.cwd(), permission_mode: 'auto' } }))
    console.log(JSON.stringify({ event: 'step_update', step_update: { conversation_id: 'conv-success', step_index: 0, state: 'DONE', step_type: 'user_input' } }))
    console.log(JSON.stringify({ event: 'step_update', step_update: { conversation_id: 'conv-success', step_index: 2, state: 'DONE', step_type: 'agent_response', text_delta: 'OK' } }))
    console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'conv-success', status: 'SUCCESS', response: 'OK\\n', duration_seconds: 1.2, num_turns: 1, structured_output: { ok: true }, usage: ${USAGE} } }))
  `)

  const task = 'TASK_CANARY: return {"ok":true} — with "quotes" and unicode ✓'
  const result = runAdapter(fake, [
    '--task', task,
    '--workspace', fake.workspace,
    '--model', 'gemini-4-hydrogen-high',
    '--effort', 'high',
    '--timeout', '30s',
    '--schema', OK_SCHEMA,
    '--conversation', 'conv-previous',
    '--json'
  ], {
    GEMINI_API_KEY: 'canary-secret',
    AGY_ADC_AUTH: 'true',
    DSH_TEST_CANARY: 'must-not-leak'
  })

  assert.equal(result.status, 0, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, true)
  assert.equal(out.status, 'succeeded_candidate')
  assert.equal(out.conversationId, 'conv-success')
  assert.equal(out.output, 'OK\n')
  assert.deepEqual(out.structured, { ok: true })
  assert.equal(out.usage.total_tokens, 42)
  assert.equal(out.denied, false)
  assert.equal(out.softDenied, false)
  assert.equal(out.exitCode, 0)
  assert.equal(out.diagnostic, null)

  const argv = readJson(path.join(fake.out, 'argv.json'))
  const valueOf = (flag) => argv[argv.indexOf(flag) + 1]
  assert.equal(valueOf('--input-format'), 'stream-json')
  assert.equal(valueOf('--output-format'), 'stream-json')
  assert.equal(valueOf('--model'), 'gemini-4-hydrogen-high')
  assert.equal(valueOf('--effort'), 'high')
  assert.equal(valueOf('--conversation'), 'conv-previous')
  assert.equal(valueOf('--print-timeout'), '30s')
  assert.equal(valueOf('--json-schema'), OK_SCHEMA)
  assert.ok(argv.includes('--sandbox'))
  assert.ok(argv.includes('--disable-slash-commands'))
  assert.ok(!argv.includes('--mode'), 'unspecified --mode must not be forced on agy')
  assert.ok(!argv.some((arg) => arg.includes('TASK_CANARY')), 'prompt must not be placed in argv')

  const stdin = fs.readFileSync(path.join(fake.out, 'stdin.txt'), 'utf8')
  const userEvent = JSON.parse(stdin.trim())
  assert.equal(userEvent.event, 'user')
  assert.equal(userEvent.message.content, task)

  const childEnv = readJson(path.join(fake.out, 'env.json'))
  assert.equal(childEnv.GEMINI_API_KEY, undefined)
  assert.equal(childEnv.AGY_ADC_AUTH, undefined)
  assert.equal(childEnv.DSH_TEST_CANARY, undefined)
})

test('structured_output that violates the requested schema is failed', () => {
  const fake = makeFake('schema-mismatch', `
    console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'conv-schema-bad', status: 'SUCCESS', response: 'BAD_SCHEMA\\n', duration_seconds: 0.9, num_turns: 1, structured_output: { ok: 'not-a-boolean' }, usage: ${USAGE} } }))
  `)

  const result = runAdapter(fake, [
    '--task', 'return a bad schema value',
    '--workspace', fake.workspace,
    '--schema', OK_SCHEMA,
    '--json'
  ])

  assert.equal(result.status, 1, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, false)
  assert.equal(out.status, 'failed')
  assert.equal(out.exitCode, 0)
  assert.match(out.diagnostic, /does not match --schema at \$\.ok/)
  assert.match(out.diagnostic, /Fix:/)
})

test('--mode passes only documented agy values and rejects default', () => {
  const fake = makeFake('mode', `
    console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'conv-mode', status: 'SUCCESS', response: 'MODE_OK\\n', duration_seconds: 0.7, num_turns: 1, usage: ${USAGE} } }))
  `)

  const plan = runAdapter(fake, [
    '--task', 'plan mode',
    '--workspace', fake.workspace,
    '--mode', 'plan',
    '--json'
  ])
  assert.equal(plan.status, 0, plan.stderr)
  const argv = readJson(path.join(fake.out, 'argv.json'))
  assert.equal(argv[argv.indexOf('--mode') + 1], 'plan')

  const rejected = runAdapter(fake, [
    '--task', 'default is not an agy value',
    '--workspace', fake.workspace,
    '--mode', 'default',
    '--json'
  ])
  assert.equal(rejected.status, 2, rejected.stderr)
  const out = envelope(rejected)
  assert.equal(out.status, 'rejected')
  assert.match(out.diagnostic, /no --mode 'default'/i)
  assert.match(out.diagnostic, /omit --mode/i)
})

test('plain JSON output envelope is accepted', () => {
  const fake = makeFake('plain-json', `
    console.log(JSON.stringify({ conversation_id: 'conv-json', status: 'SUCCESS', response: 'JSON_OK\\n', duration_seconds: 0.8, num_turns: 1, structured_output: { ok: true }, usage: ${USAGE} }))
  `)

  const result = runAdapter(fake, [
    '--task', 'reply JSON_OK',
    '--workspace', fake.workspace,
    '--json'
  ])

  assert.equal(result.status, 0, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, true)
  assert.equal(out.status, 'succeeded_candidate')
  assert.equal(out.conversationId, 'conv-json')
  assert.equal(out.output, 'JSON_OK\n')
  assert.equal(out.usage.total_tokens, 42)
  assert.equal(out.exitCode, 0)
})

test('non-zero agy exit is failed and keeps the child exit code', () => {
  const fake = makeFake('exit-7', `
    process.stderr.write('simulated hard failure: no result\\n')
    process.exitCode = 7
  `)

  const result = runAdapter(fake, [
    '--task', 'simulate failure',
    '--workspace', fake.workspace,
    '--json'
  ])

  assert.equal(result.status, 1, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, false)
  assert.equal(out.status, 'failed')
  assert.equal(out.exitCode, 7)
  assert.equal(out.conversationId, null)
  assert.equal(out.structured, null)
  assert.match(out.diagnostic, /exited 7/)
  assert.match(out.diagnostic, /Fix:/)
})

test('invalid JSON on stdout is failed, not a success', () => {
  const fake = makeFake('bad-json', `
    console.log('this is not json')
  `)

  const result = runAdapter(fake, [
    '--task', 'emit bad json',
    '--workspace', fake.workspace,
    '--json'
  ])

  assert.equal(result.status, 1, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, false)
  assert.equal(out.status, 'failed')
  assert.equal(out.exitCode, 0)
  assert.match(out.diagnostic, /invalid JSON/i)
  assert.doesNotMatch(out.diagnostic, /this is not json/)
})

test('timeout kills the fake agy process tree and maps to timeout', async () => {
  const fake = makeFake('timeout', `
    console.log(JSON.stringify({ event: 'init', conversation_id: 'conv-timeout', init: { cwd: process.cwd(), permission_mode: 'auto' } }))
    fs.writeFileSync(OUT + '/pid.txt', String(process.pid))
    setInterval(() => {}, 1000)
  `)

  const result = runAdapter(fake, [
    '--task', 'hang forever',
    '--workspace', fake.workspace,
    '--timeout', '200ms',
    '--json'
  ])

  assert.equal(result.status, 3, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, false)
  assert.equal(out.status, 'timeout')
  assert.equal(out.conversationId, 'conv-timeout')
  assert.match(out.diagnostic, /timed out/i)
  assert.match(out.diagnostic, /Fix:/)

  const pidFile = path.join(fake.out, 'pid.txt')
  await waitForFile(pidFile)
  await waitForDeath(Number(fs.readFileSync(pidFile, 'utf8')))
})

test('soft-deny is blocked even when agy exits 0 with SUCCESS', () => {
  const fake = makeFake('soft-deny', `
    process.stderr.write('Soft-denied tool run_command: approval required in headless mode. Add a permissions.allow rule to allow it.\\n')
    console.log(JSON.stringify({ event: 'init', conversation_id: 'conv-soft', init: { cwd: process.cwd(), permission_mode: 'default' } }))
    console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'conv-soft', status: 'SUCCESS', response: 'DENIED_ACTION\\n', duration_seconds: 1.1, num_turns: 1, usage: ${USAGE} } }))
  `)

  const result = runAdapter(fake, [
    '--task', 'try a denied action',
    '--workspace', fake.workspace,
    '--json'
  ])

  assert.equal(result.status, 4, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, false)
  assert.equal(out.status, 'blocked')
  assert.equal(out.exitCode, 0)
  assert.equal(out.denied, true)
  assert.equal(out.softDenied, true)
  assert.match(out.diagnostic, /soft-denied/i)
  assert.match(out.diagnostic, /Fix:/)
})

test('workspace must be absolute and must exist', () => {
  const fake = makeFake('workspace', '')

  const relative = runAdapter(fake, [
    '--task', 'relative workspace',
    '--workspace', 'not-absolute',
    '--json'
  ])
  assert.equal(relative.status, 2, relative.stderr)
  const relativeOut = envelope(relative)
  assert.equal(relativeOut.status, 'rejected')
  assert.equal(relativeOut.ok, false)
  assert.match(relativeOut.diagnostic, /absolute/i)
  assert.match(relativeOut.diagnostic, /Fix:/)

  const missing = runAdapter(fake, [
    '--task', 'missing workspace',
    '--workspace', path.join(tmpRoot, 'does-not-exist-anywhere'),
    '--json'
  ])
  assert.equal(missing.status, 2, missing.stderr)
  const missingOut = envelope(missing)
  assert.equal(missingOut.status, 'rejected')
  assert.match(missingOut.diagnostic, /exist/i)
})

test('missing agy executable is failed with an actionable AGY_BIN hint', () => {
  const missing = path.join(tmpRoot, 'missing-agy.exe')
  const fake = { dir: tmpRoot, workspace: tmpRoot, fake: missing, out: tmpRoot }

  const result = runAdapter(fake, [
    '--task', 'spawn missing agy',
    '--workspace', fake.workspace,
    '--json'
  ])

  assert.equal(result.status, 1, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, false)
  assert.equal(out.status, 'failed')
  assert.match(out.diagnostic, /not found/i)
  assert.match(out.diagnostic, /AGY_BIN/)
  assert.match(out.diagnostic, /Fix:/)
})

test('authentication failure is blocked, not failed/timeout', () => {
  const fake = makeFake('auth-exit', `
    process.stderr.write('Authentication required. Please visit the URL to log in.\\n')
    process.stderr.write('Authentication required. Waiting for authentication (timeout 60s)...\\n')
    process.exit(1)
  `)

  const result = runAdapter(fake, [
    '--task', 'auth required',
    '--workspace', fake.workspace,
    '--timeout', '5s',
    '--json'
  ])

  assert.equal(result.status, 4, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, false)
  assert.equal(out.status, 'blocked')
  assert.equal(out.denied, true)
  assert.match(out.diagnostic, /AGY_NOT_AUTHENTICATED|authentication/i)
})

test('authentication prompt that hangs is blocked on timeout, not timeout', () => {
  const fake = makeFake('auth-hang', `
    process.stderr.write('Authentication required. Waiting for authentication (timeout 60s)...\\n')
    setInterval(() => {}, 1000)
  `)

  const result = runAdapter(fake, [
    '--task', 'auth hang',
    '--workspace', fake.workspace,
    '--timeout', '200ms',
    '--json'
  ])

  assert.equal(result.status, 4, result.stderr)
  const out = envelope(result)
  assert.equal(out.ok, false)
  assert.equal(out.status, 'blocked')
  assert.equal(out.denied, true)
  assert.match(out.diagnostic, /AGY_NOT_AUTHENTICATED|authentication/i)
})

test('--help documents the required flags and exit codes', () => {
  const result = spawnSync(process.execPath, [script, '--help'], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true
  })

  assert.equal(result.status, 0, result.stderr)
  for (const text of ['--task', '--workspace', '--model', '--effort', '--timeout', '--schema', '--conversation', '--mode', 'Exit codes']) {
    assert.match(result.stdout, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
  assert.match(result.stdout, /stdin/i)
})

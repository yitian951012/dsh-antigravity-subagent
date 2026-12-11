// Observation-surface redaction contract (plan §6.1 / A-2).
// These tests are written against the *server-side* envelope: anything that
// reaches the client must already be stripped here; the UI never decides.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Buffer } from 'node:buffer'

import {
  redactText,
  redactEvent,
  redactNormalizedEvent,
  MAX_FIELD_BYTES,
  TRUNCATION_MARKER,
} from '../../lib/redact.mjs'
import { normalizeUpdate } from '../../lib/acp/normalize.mjs'

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '..', '..')
const WORKSPACE = 'E:\\dsh-workspace\\sample'

const CANARY = 'ARK-CANARY-9F3A-42'

// Distinct high-confidence secret shapes, all matching the documented baseline
// in security/threat-model-v0.1.md §3.3.
const SECRETS = {
  openai: 'sk-proj-ARKCANARY0000000000000000',
  googleApiKey: 'AIzaARKCANARY0000000000000000000000',
  googleOAuth: 'ya29.ARKCANARY0000000000000000',
  googleRefresh: '1//ARKCANARY0000000000000000',
  github: 'ghp_ARKCANARY00000000000000000000000',
  slack: 'xoxb-ARK-CANARY-000000000000',
  bearer: 'Bearer ARKCANARYBEARER0000000000000000',
  query: 'token=ARKCANARYQUERYVALUE',
  pem: '-----BEGIN PRIVATE KEY-----\nMIIEARKCANARYBLOCKMATERIAL\n-----END PRIVATE KEY-----',
}

function assertNoCanary(value, label = '') {
  const json = JSON.stringify(value)
  assert.ok(!json.includes(CANARY), `${label}: plaintext canary leaked -> ${json.slice(0, 300)}`)
}

function assertNoSecretMaterial(value, label = '') {
  const json = JSON.stringify(value)
  assert.ok(!json.includes('ARKCANARY'), `${label}: secret fragment leaked -> ${json.slice(0, 300)}`)
}

// ---------------------------------------------------------------------------
// redactText
// ---------------------------------------------------------------------------

test('redactText replaces every documented secret pattern with a typed placeholder', () => {
  const input = [
    `openai=${SECRETS.openai}`,
    `google_api_key=${SECRETS.googleApiKey}`,
    `oauth_access=${SECRETS.googleOAuth}`,
    `oauth_refresh=${SECRETS.googleRefresh}`,
    `github=${SECRETS.github}`,
    `slack=${SECRETS.slack}`,
    `authorization=${SECRETS.bearer}`,
    `query=${SECRETS.query}`,
  ].join('\n')

  const out = redactText(input)

  assert.match(out, /\[REDACTED:openai_key\]/)
  assert.match(out, /\[REDACTED:google_api_key\]/)
  assert.match(out, /\[REDACTED:google_oauth\]/)
  assert.match(out, /\[REDACTED:github_token\]/)
  assert.match(out, /\[REDACTED:slack_token\]/)
  assert.match(out, /\[REDACTED:bearer\]/)
  assert.match(out, /\[REDACTED:credential\]/)
  assertNoSecretMaterial(out, 'redactText')
})

test('redactText removes PEM private-key blocks entirely', () => {
  const out = redactText(`before\n${SECRETS.pem}\nafter`)
  assert.equal(out.includes('ARKCANARY'), false)
  assert.equal(out.includes('BEGIN'), false)
  assert.equal(out.includes('after'), true)
  assert.match(out, /\[REDACTED:private_key\]/)
})

test('redactText neutralizes control and bidi characters instead of passing them through', () => {
  const dirty = 'label\u0000: A\u001b[31mB\u202Eevil\u202C C\u200B\u200E\u2066D\u2069\u00AD\u0007E'
  const out = redactText(dirty)

  assert.doesNotMatch(out, /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/)
  assert.doesNotMatch(out, /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/)
  assert.equal(out.includes('label'), true)
  assert.equal(out.includes('E'), true)
  // The RTL override must not reorder anything: strip it, keep logical order.
  assert.ok(out.indexOf('Bevil') !== -1, 'logical order must survive bidi stripping')
})

test('redactText truncates oversized fields by UTF-8 bytes and marks the cut', () => {
  const ascii = redactText('A'.repeat(MAX_FIELD_BYTES * 3))
  assert.ok(Buffer.byteLength(ascii, 'utf8') <= MAX_FIELD_BYTES)
  assert.ok(ascii.endsWith(TRUNCATION_MARKER))

  const multibyte = redactText('你'.repeat(4000))
  assert.ok(Buffer.byteLength(multibyte, 'utf8') <= MAX_FIELD_BYTES)
  assert.ok(multibyte.endsWith(TRUNCATION_MARKER))
  // Never emit a replacement char from cutting a code point in half.
  assert.equal(multibyte.includes('\uFFFD'), false)
})

test('redactText fails safe on non-string input', () => {
  assert.equal(redactText(null), '')
  assert.equal(redactText(undefined), '')
  assert.equal(redactText(42), '')
  assert.equal(redactText({ text: CANARY }), '')
})

// ---------------------------------------------------------------------------
// redactEvent: thought
// ---------------------------------------------------------------------------

test('thought chunks are withheld by default and carry no canary', () => {
  const thought = {
    sessionUpdate: 'agent_thought_chunk',
    content: { text: `plan: use ${SECRETS.openai} then write ${CANARY}`, type: 'text' },
  }

  const env = redactEvent(thought)

  assert.equal(env.v, 1)
  assert.equal(env.kind, 'thought')
  assert.equal('text' in env.payload, false)
  assert.equal(env.payload.withheld, true)
  assertNoCanary(env, 'thought envelope')
  assertNoSecretMaterial(env, 'thought envelope')

  const withheld = env.redactions.find((r) => r.why === 'thought_withheld')
  assert.ok(withheld, 'thought withholding must be recorded')
  assert.equal(withheld.hits, 1)
})

test('thought content is only returned when explicitly requested, and still redacted', () => {
  const thought = {
    sessionUpdate: 'agent_thought_chunk',
    content: { text: `thinking about ${SECRETS.github}`, type: 'text' },
  }

  const env = redactEvent(thought, { includeThought: true })

  assert.equal(env.kind, 'thought')
  assert.equal(typeof env.payload.text, 'string')
  assert.equal(env.payload.text.includes('thinking about'), true)
  assertNoSecretMaterial(env, 'opt-in thought envelope')
})

// ---------------------------------------------------------------------------
// redactEvent: tool calls (files / commands / paths)
// ---------------------------------------------------------------------------

test('write_file Content is never emitted, only its size', () => {
  const content = `SECRETS=${SECRETS.openai}\n${CANARY}`
  const event = {
    sessionUpdate: 'tool_call',
    toolCallId: 'call_42',
    name: 'write_file',
    kind: 'edit',
    status: 'in_progress',
    title: 'File docs/capsule/out.txt',
    locations: [{ path: 'E:\\dsh-workspace\\sample\\docs\\capsule\\out.txt' }],
    rawInput: {
      Path: 'E:\\dsh-workspace\\sample\\docs\\capsule\\out.txt',
      Content: content,
    },
  }

  const env = redactEvent(event, { workspaceRoot: WORKSPACE })

  assert.equal(env.kind, 'tool')
  assert.equal(env.payload.name, 'write_file')
  assert.equal(env.payload.file.path, 'docs/capsule/out.txt')
  assert.equal(env.payload.file.bytes, Buffer.byteLength(content, 'utf8'))
  assert.equal('rawInput' in env.payload, false)
  assertNoCanary(env, 'write_file envelope')
  assertNoSecretMaterial(env, 'write_file envelope')

  const body = env.redactions.find((r) => r.field === 'rawInput.Content' && r.why === 'file_body')
  assert.ok(body, 'file body must be recorded as withheld')
})

test('tool_call_update diff bodies (completed edits) are also dropped', () => {
  const event = {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'call_42',
    name: 'write_file',
    status: 'completed',
    content: [
      {
        type: 'diff',
        path: 'E:\\dsh-workspace\\sample\\docs\\capsule\\out.txt',
        newText: `${CANARY}\n${SECRETS.googleOAuth}`,
      },
    ],
    rawOutput: { output: `${CANARY}` },
  }

  const env = redactEvent(event, { workspaceRoot: WORKSPACE })

  assertNoCanary(env, 'diff envelope')
  assertNoSecretMaterial(env, 'diff envelope')
  assert.ok(env.redactions.some((r) => r.why === 'file_body'))
  assert.ok(env.redactions.some((r) => r.why === 'output_withheld'))
})

test('run_command leaks neither arguments nor extra rawInput fields', () => {
  const commandLine = `pwsh -NoProfile -Command "Write-Output ${CANARY}"`
  const event = {
    sessionUpdate: 'tool_call',
    toolCallId: 'call_1',
    name: 'run_command',
    kind: 'execute',
    status: 'in_progress',
    title: commandLine,
    rawInput: {
      CommandLine: commandLine,
      NotificationTimeoutSeconds: 150,
      WaitMsBeforeAsync: 5000,
      toolSummary: `leak ${CANARY}`,
    },
  }

  const env = redactEvent(event, { workspaceRoot: WORKSPACE })
  const json = JSON.stringify(env)

  assert.equal(env.payload.command.argv0, 'pwsh')
  assert.equal(env.payload.command.argc, 4)
  assert.match(env.payload.command.hash, /^[0-9a-f]{12}$/)
  assert.equal(env.payload.title, 'pwsh')
  assert.equal(json.includes(CANARY), false)
  assert.equal(json.includes('-NoProfile'), false)
  assert.equal(json.includes('NotificationTimeoutSeconds'), false)
  assert.equal(json.includes('WaitMsBeforeAsync'), false)
  assert.ok(env.redactions.some((r) => r.why === 'command_args'))

  // Hash is a stable fingerprint of the exact command, not of the whole event.
  const again = redactEvent(event)
  const different = redactEvent({
    ...event,
    rawInput: { CommandLine: 'pwsh -Command "Write-Output other"' },
  })
  assert.equal(env.payload.command.hash, again.payload.command.hash)
  assert.notEqual(env.payload.command.hash, different.payload.command.hash)
})

test('paths outside the workspace collapse to outside:<basename>', () => {
  const outside = redactEvent(
    {
      sessionUpdate: 'tool_call',
      toolCallId: 'call_9',
      name: 'write_file',
      kind: 'edit',
      status: 'pending',
      rawInput: { Path: 'C:\\Users\\alice\\.ssh\\id_rsa', Content: 'x' },
    },
    { workspaceRoot: WORKSPACE },
  )

  assert.equal(outside.payload.file.path, 'outside:id_rsa')
  assert.ok(outside.redactions.some((r) => r.why === 'path_outside_workspace'))
  assert.equal(JSON.stringify(outside).includes('alice'), false)

  const traversal = redactEvent(
    {
      sessionUpdate: 'tool_call',
      toolCallId: 'call_10',
      name: 'read_file',
      kind: 'read',
      status: 'in_progress',
      rawInput: { Path: '..\\..\\secrets.txt' },
    },
    { workspaceRoot: WORKSPACE },
  )

  assert.equal(traversal.payload.file.path, 'outside:secrets.txt')
})

test('unknown tools expose key names only, never values', () => {
  const event = {
    sessionUpdate: 'tool_call',
    toolCallId: 'call_77',
    name: 'mystery_tool',
    kind: 'other',
    status: 'pending',
    rawInput: { Query: CANARY, apiKey: SECRETS.openai, nested: { deep: CANARY } },
  }

  const env = redactEvent(event, { workspaceRoot: WORKSPACE })

  assert.deepEqual(env.payload.inputKeys, ['Query', 'apiKey', 'nested'])
  assertNoCanary(env, 'unknown tool envelope')
  assertNoSecretMaterial(env, 'unknown tool envelope')
  assert.ok(env.redactions.some((r) => r.why === 'input_withheld'))
})

// ---------------------------------------------------------------------------
// redactEvent: meta / usage / envelope contract
// ---------------------------------------------------------------------------

test('available_commands_update keeps only a count and records the dropped bulk', () => {
  const commands = ['goal', 'compact', 'schedule', 'browser'].map((name) => ({
    name,
    description: `${CANARY} `.repeat(200),
  }))

  const env = redactEvent({ sessionUpdate: 'available_commands_update', availableCommands: commands })

  assert.equal(env.kind, 'meta')
  assert.equal(env.payload.event, 'available_commands')
  assert.equal(env.payload.count, 4)
  assert.ok(JSON.stringify(env).length < 1000, 'bulk command descriptions must not be carried')
  assertNoCanary(env, 'available_commands envelope')

  const bulk = env.redactions.find((r) => r.why === 'bulk_body')
  assert.ok(bulk)
  assert.equal(bulk.hits, 4)
})

test('usage_update carries only finite non-negative counters', () => {
  const good = redactEvent({ sessionUpdate: 'usage_update', used: 27327, size: 1048576 })
  assert.equal(good.kind, 'usage')
  assert.deepEqual(good.payload, { used: 27327, size: 1048576 })

  const weird = redactEvent({ sessionUpdate: 'usage_update', used: -5, size: 'lots' })
  assert.deepEqual(weird.payload, { used: 0, size: 0 })
})

test('session_info and mode updates are sanitized text only', () => {
  const info = redactEvent({
    sessionUpdate: 'session_info_update',
    title: `Run ${SECRETS.googleOAuth} \u202Ewith file`,
  })
  assert.equal(info.kind, 'meta')
  assert.equal(info.payload.event, 'session_info')
  assertNoSecretMaterial(info, 'session title envelope')
  assert.doesNotMatch(info.payload.title, /\u202E/)

  const mode = redactEvent({ sessionUpdate: 'current_mode_update', currentModeId: 'accept-edits' })
  assert.deepEqual(mode.payload, { event: 'current_mode', modeId: 'accept-edits' })
})

test('envelope shape is stable, JSON-safe, and redactions are well formed', () => {
  const env = redactEvent({
    sessionUpdate: 'agent_message_chunk',
    content: { text: 'hello', type: 'text' },
  })

  assert.deepEqual(Object.keys(env).sort(), ['kind', 'payload', 'redactions', 'v'])
  assert.equal(env.v, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(env)), env)

  const withHits = redactEvent({
    sessionUpdate: 'agent_message_chunk',
    content: { text: 'token=AAAA token=BBBB', type: 'text' },
  })

  for (const r of withHits.redactions) {
    assert.deepEqual(Object.keys(r).sort(), ['field', 'hits', 'why'])
    assert.equal(typeof r.field, 'string')
    assert.equal(typeof r.why, 'string')
    assert.ok(Number.isInteger(r.hits) && r.hits > 0)
  }

  const secretHits = withHits.redactions.find((r) => r.why === 'secret_pattern')
  assert.ok(secretHits)
  assert.equal(secretHits.hits, 2)
  assert.equal(secretHits.field, 'content.text')
  assert.match(withHits.payload.text, /\[REDACTED:credential\]/)
})

test('envelope unwraps the ACP wrapper and handles unknown event types', () => {
  const wrapped = redactEvent({
    sessionId: 'de9a1431-05ea-4e76-b6c2-077468102134',
    update: { sessionUpdate: 'usage_update', used: 1, size: 2 },
  })
  assert.deepEqual(wrapped.payload, { used: 1, size: 2 })

  const unknown = redactEvent({ sessionUpdate: 'mystery_update', data: CANARY })
  assert.equal(unknown.kind, 'unknown')
  assert.equal(unknown.payload.sourceKind, 'mystery_update')
  assertNoCanary(unknown, 'unknown event envelope')
})

test('redactEvent fails closed instead of throwing or echoing raw fields', () => {
  const hostile = {
    get sessionUpdate() {
      throw new Error(`boom ${CANARY}`)
    },
    content: { text: CANARY },
  }

  const env = redactEvent(hostile)
  assert.equal(env.kind, 'unknown')
  assertNoCanary(env, 'fail-closed envelope')
  assert.ok(env.redactions.some((r) => r.why === 'redaction_error'))
})

// ---------------------------------------------------------------------------
// Canary sweep across every risky surface
// ---------------------------------------------------------------------------

test('canary sweep: no canary reaches an envelope from A-2 surfaces', () => {
  const events = [
    {
      sessionUpdate: 'agent_thought_chunk',
      content: { text: `${CANARY}`, type: 'text' },
    },
    {
      sessionUpdate: 'tool_call',
      toolCallId: 'call_a',
      name: 'write_file',
      kind: 'edit',
      status: 'in_progress',
      rawInput: { Path: 'E:\\dsh-workspace\\sample\\a.txt', Content: CANARY },
    },
    {
      sessionUpdate: 'tool_call',
      toolCallId: 'call_b',
      name: 'run_command',
      kind: 'execute',
      status: 'in_progress',
      rawInput: { CommandLine: `pwsh -Command "echo ${CANARY}"` },
    },
    {
      sessionUpdate: 'available_commands_update',
      availableCommands: [{ name: 'goal', description: CANARY }],
    },
  ]

  for (const [index, event] of events.entries()) {
    const env = redactEvent(event, { workspaceRoot: WORKSPACE })
    assertNoCanary(env, `event[${index}] ${event.sessionUpdate}`)
  }
})

test('redactText catches JSON-style credentials, JWTs, and unterminated key blocks', () => {
  const json = '{"password":"ARKCANARYJSON","client_secret":"ARKCANARYCLIENT"}'
  const jsonOut = redactText(json)
  assert.equal(jsonOut.includes('ARKCANARY'), false)
  assert.match(jsonOut, /password=\[REDACTED:credential\]/)

  const jwt = 'eyJARKCANARYHEADER.ARKCANARYPAYLOAD.ARKCANARYSIGNATURE'
  const jwtOut = redactText(jwt)
  assert.equal(jwtOut.includes('ARKCANARY'), false)
  assert.match(jwtOut, /\[REDACTED:jwt\]/)

  const orphan = '-----BEGIN RSA PRIVATE KEY-----\nMIIEARKCANARYTAIL'
  const orphanOut = redactText(orphan)
  assert.equal(orphanOut.includes('ARKCANARY'), false)
  assert.match(orphanOut, /\[REDACTED:private_key\]/)
})

test('workspace root fragments and split-chunk path tails are scrubbed', () => {
  const workspace = 'E:\\dsh-workspace\\将谷歌反重力作为子代理'

  // A chunk that cut the root mid-segment must not surface as outside:<dir>.
  const cut = redactText('see E:/dsh-workspace/将谷歌反重力作为子', { workspaceRoot: workspace })
  assert.equal(cut.includes('将谷歌反重力'), false)
  assert.match(cut, /<workspace>/)

  // A later chunk may carry only the root tail, without the drive prefix.
  const tails = redactText(
    'A 将谷歌反重力作为子代理\\docs\\a.txt B dsh-workspace/将谷歌反重力作为子代理/docs/b.txt C',
    { workspaceRoot: workspace },
  )
  assert.equal(tails.includes('将谷歌反重力'), false)
  assert.match(tails, /docs[\\/]a\.txt/)
  assert.match(tails, /docs\/b\.txt/)
})

test('absolute paths rendered as /E:/... still normalize into the workspace', () => {
  const env = redactEvent(
    {
      sessionUpdate: 'tool_call',
      toolCallId: 'call_x',
      name: 'read_file',
      kind: 'read',
      status: 'in_progress',
      locations: [{ path: '/E:/dsh-workspace/sample/docs/a.txt' }],
    },
    { workspaceRoot: WORKSPACE },
  )
  assert.equal(env.payload.locations[0], 'docs/a.txt')
})

test('control-character hits are counted and prototype-ish input keys are dropped', () => {
  const controls = redactEvent({
    sessionUpdate: 'agent_message_chunk',
    content: { text: 'a\u0001b\u202Ec\u200Bd', type: 'text' },
  })
  const hit = controls.redactions.find((r) => r.why === 'control_chars')
  assert.ok(hit)
  assert.equal(hit.hits, 3)
  assert.equal(hit.field, 'content.text')

  const polluted = JSON.parse('{"__proto__":{"polluted":true},"constructor":"x","Query":"q"}')
  const unknown = redactEvent({
    sessionUpdate: 'tool_call',
    toolCallId: 'call_proto',
    name: 'mystery_tool',
    kind: 'other',
    status: 'pending',
    rawInput: polluted,
  })
  assert.deepEqual(unknown.payload.inputKeys, ['Query'])
  assert.equal(Object.getPrototypeOf(unknown.payload), Object.prototype)
})

test('redaction is read-only: a deep-frozen event still redacts', () => {
  const deepFreeze = (value) => {
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) deepFreeze(child)
      Object.freeze(value)
    }
    return value
  }
  const event = deepFreeze({
    sessionUpdate: 'tool_call',
    toolCallId: 'call_frozen',
    name: 'write_file',
    kind: 'edit',
    status: 'pending',
    rawInput: { Path: 'E:\\dsh-workspace\\sample\\a.txt', Content: 'CANARY-free body' },
  })
  const env = redactEvent(event, { workspaceRoot: WORKSPACE })
  assert.equal(env.payload.file.path, 'a.txt')
})

// ---------------------------------------------------------------------------
// Replay of captured ACP evidence (A-2 on real traffic, not just fixtures)
// ---------------------------------------------------------------------------

const EVIDENCE_ROOT = path.resolve(PLUGIN_ROOT, '..', 'docs', 'evidence')
const REPO_ROOT = path.resolve(PLUGIN_ROOT, '..')

function loadUpdates(relDir) {
  const file = path.join(EVIDENCE_ROOT, relDir, 'updates.ndjson')
  if (!fs.existsSync(file)) return null
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

test('captured ACP evidence replays without bodies, arguments, or absolute paths', (t) => {
  const corpus = [
    'p1c/c2-cancel',
    'p1c/f4-readonly',
    'p1c/c3-concurrency2/run-A',
    'p1c/c3-concurrency2/run-B',
    'phase0/acp-write-allow',
    'phase0/acp-plan-allow',
  ]

  let replayed = 0
  for (const rel of corpus) {
    const events = loadUpdates(rel)
    if (!events) {
      t.diagnostic(`skipping missing evidence corpus: ${rel}`)
      continue
    }
    replayed += events.length

    const envelopes = events.map((event) => redactEvent(event, { workspaceRoot: REPO_ROOT }))
    const nonMessage = envelopes
      .filter((env) => env.kind !== 'message')
      .map((env) => JSON.stringify(env.payload))
      .join('\n')

    assert.equal(
      /READONLY_CANARY|ALLOW_TEST/.test(nonMessage),
      false,
      `${rel}: canary reached a tool/thought/meta payload`,
    )

    for (const [index, env] of envelopes.entries()) {
      const context = `${rel}[${index}] ${env.kind}`
      const payloadJson = JSON.stringify(env.payload)

      assert.equal(payloadJson.includes('dsh-workspace'), false, `${context}: absolute workspace path`)
      assert.equal(
        payloadJson.includes('将谷歌反重力作为子代理'),
        false,
        `${context}: workspace directory name`,
      )
      assert.equal(
        /NotificationTimeoutSeconds|WaitMsBeforeAsync|-Seconds 120|Run 120 second/.test(payloadJson),
        false,
        `${context}: command arguments`,
      )
      assert.equal(/rawInput|newText/.test(payloadJson), false, `${context}: raw tool payload`)
      assert.ok(
        Buffer.byteLength(payloadJson, 'utf8') <= MAX_FIELD_BYTES,
        `${context}: payload exceeds ${MAX_FIELD_BYTES}B`,
      )
      if (env.kind === 'thought') {
        assert.equal('text' in env.payload, false, `${context}: thought text must stay withheld`)
      }
    }
  }

  t.diagnostic(`replayed ${replayed} captured ACP events`)
})

// ---------------------------------------------------------------------------
// Normalized-event egress: normalize (default, raw dropped) → redaction
// ---------------------------------------------------------------------------

const RUN_COMMAND_EVENT = {
  type: 'tool',
  callId: 'call_2433336691532034983',
  name: 'run_command',
  kind: 'execute',
  title: 'Start-Sleep -Seconds 120',
  status: 'in_progress',
  contentBytes: 0,
  contentCount: 1,
  rawInputKeys: ['CommandLine', 'NotificationTimeoutSeconds', 'WaitMsBeforeAsync', 'toolSummary'],
  rawInputBytes: 180,
  rawOutputBytes: 10,
}

test('normalized execute tool: title degrades to argv0, command text never survives', () => {
  const env = redactNormalizedEvent(RUN_COMMAND_EVENT)
  const json = JSON.stringify(env)

  assert.equal(env.v, 1)
  assert.equal(env.kind, 'tool')
  assert.equal(env.payload.callId, RUN_COMMAND_EVENT.callId)
  assert.equal(env.payload.kind, 'execute')
  assert.equal(env.payload.status, 'in_progress')
  assert.equal(env.payload.title, 'Start-Sleep')
  assert.equal(env.payload.command.argv0, 'Start-Sleep')
  assert.equal(env.payload.command.argc, 3)
  assert.match(env.payload.command.hash, /^[0-9a-f]{12}$/)
  assert.equal(json.includes('-Seconds 120'), false)
  assert.equal(json.includes('Start-Sleep -Seconds 120'), false)
  assert.equal(json.includes('NotificationTimeoutSeconds'), false)
  assert.ok(env.redactions.some((r) => r.why === 'command_text'))

  // Even if an upstream caller opts into keepRaw, bodies must not leave here.
  const keptRaw = redactNormalizedEvent({
    ...RUN_COMMAND_EVENT,
    contentText: `command output with ${CANARY}`,
    raw: {
      input: { CommandLine: `pwsh -Command "echo ${CANARY}"` },
      output: { output: `${CANARY}` },
      content: null,
    },
  })
  assertNoCanary(keptRaw, 'keepRaw normalized tool')
  assert.equal(JSON.stringify(keptRaw).includes('"-Seconds'), false)
  assert.ok(keptRaw.redactions.some((r) => r.why === 'content_withheld'))
  assert.ok(keptRaw.redactions.some((r) => r.why === 'raw_withheld'))
})

test('normalized thought is withheld by default; opt-in content is still redacted', () => {
  const thought = { type: 'thought', text: `plan ${SECRETS.openai} then ${CANARY}`, chunks: 2, bytes: 64 }

  const env = redactNormalizedEvent(thought)
  assert.equal(env.kind, 'thought')
  assert.deepEqual(env.payload, { withheld: true })
  assertNoCanary(env, 'normalized thought envelope')
  assert.ok(env.redactions.some((r) => r.why === 'thought_withheld'))

  const shown = redactNormalizedEvent(thought, { includeThought: true })
  assert.equal(shown.payload.text.includes('plan'), true)
  assertNoSecretMaterial(shown, 'opt-in normalized thought')
})

test('normalized message text is redacted, counted, and 4KB-truncated', () => {
  const message = {
    type: 'message',
    text: `use ${SECRETS.googleOAuth} and token=AAAA token=BBBB`,
    chunks: 3,
    bytes: 120,
  }

  const env = redactNormalizedEvent(message)
  assert.equal(env.kind, 'message')
  assert.match(env.payload.text, /\[REDACTED:google_oauth\]/)
  assertNoSecretMaterial(env, 'normalized message envelope')
  assert.equal(env.payload.truncated, false)

  const secret = env.redactions.find((r) => r.why === 'secret_pattern')
  assert.ok(secret)
  assert.equal(secret.field, 'text')
  assert.equal(secret.hits, 3)

  const cut = redactNormalizedEvent({ type: 'message', text: 'A'.repeat(MAX_FIELD_BYTES * 3) })
  assert.equal(cut.payload.truncated, true)
  assert.ok(Buffer.byteLength(cut.payload.text, 'utf8') <= MAX_FIELD_BYTES)
  assert.ok(cut.payload.text.endsWith(TRUNCATION_MARKER))
})

test('normalized usage/meta/notice keep only finite or whitelisted fields', () => {
  const usage = redactNormalizedEvent({ type: 'usage', used: 27327, size: 1048576, fraction: 0.026 })
  assert.equal(usage.kind, 'usage')
  assert.equal(usage.payload.used, 27327)
  assert.equal(usage.payload.size, 1048576)
  assert.ok(Math.abs(usage.payload.fraction - 27327 / 1048576) < 1e-9)

  const badUsage = redactNormalizedEvent({
    type: 'usage',
    used: 'x',
    size: Number.POSITIVE_INFINITY,
    fraction: Number.NaN,
    secretBlob: CANARY,
  })
  assert.deepEqual(badUsage.payload, { used: 0, size: 0, fraction: null })
  assertNoCanary(badUsage, 'usage envelope')

  const title = redactNormalizedEvent({
    type: 'meta',
    key: 'title',
    value: `Run ${SECRETS.googleOAuth} \u202Eok`,
  })
  assert.equal(title.kind, 'meta')
  assert.equal(title.payload.key, 'title')
  assertNoSecretMaterial(title, 'meta title envelope')
  assert.doesNotMatch(title.payload.value, /\u202E/)

  const config = redactNormalizedEvent({
    type: 'meta',
    key: 'config',
    value: { model: 'gemini-4-hydrogen', thinkingLevel: 'high', nested: { large: CANARY }, token: SECRETS.github },
    rawKeys: ['model', 'thinkingLevel', 'nested', 'token', '__proto__'],
  })
  assert.equal(config.payload.key, 'config')
  assert.equal(config.payload.value.model, 'gemini-4-hydrogen')
  assert.equal('nested' in config.payload.value, false)
  assert.equal(JSON.stringify(config).includes('ARKCANARY'), false)

  const unknownMeta = redactNormalizedEvent({ type: 'meta', key: 'custom', value: CANARY, extra: 'x' })
  assert.deepEqual(unknownMeta.payload, {})
  assertNoCanary(unknownMeta, 'unknown meta envelope')
  assert.ok(unknownMeta.redactions.some((r) => r.why === 'unknown_meta'))

  const notice = redactNormalizedEvent({
    type: 'notice',
    code: 'available_commands',
    count: 200,
    body: `${CANARY} `.repeat(100),
  })
  assert.deepEqual(notice.payload, { code: 'available_commands', count: 200 })
  assertNoCanary(notice, 'notice envelope')
  assert.ok(notice.redactions.some((r) => r.why === 'body_withheld'))

  const unknownNotice = redactNormalizedEvent({
    type: 'notice',
    code: 'unknown_update',
    updateType: 'plan_update',
    data: CANARY,
  })
  assert.equal(unknownNotice.payload.code, 'unknown_update')
  assert.equal(unknownNotice.payload.updateType, 'plan_update')
  assertNoCanary(unknownNotice, 'unknown notice envelope')
})

test('normalized envelope contract: v1 shape, fail-closed, JSON-safe', () => {
  const env = redactNormalizedEvent({ type: 'message', text: 'hello' })
  assert.deepEqual(Object.keys(env).sort(), ['kind', 'payload', 'redactions', 'v'])
  assert.equal(env.v, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(env)), env)

  for (const bad of [null, undefined, 42, 'x', [], {}]) {
    const out = redactNormalizedEvent(bad)
    assert.equal(out.kind, 'unknown')
    assert.deepEqual(out.payload, {})
    assert.ok(out.redactions.length >= 1)
  }

  const hostile = {
    get type() {
      throw new Error(`boom ${CANARY}`)
    },
    text: CANARY,
  }
  const out = redactNormalizedEvent(hostile)
  assert.equal(out.kind, 'unknown')
  assertNoCanary(out, 'fail-closed normalized envelope')
  assert.ok(out.redactions.some((r) => r.why === 'redaction_error'))

  const unknown = redactNormalizedEvent({ type: 'future_event', text: CANARY })
  assert.equal(unknown.kind, 'unknown')
  assert.equal(unknown.payload.sourceType, 'future_event')
  assertNoCanary(unknown, 'unknown normalized envelope')
})

test('normalize → redactNormalizedEvent pipeline keeps captured evidence clean', (t) => {
  const corpus = ['p1c/c2-cancel', 'p1c/f4-readonly', 'phase0/acp-write-allow', 'phase0/acp-plan-allow']
  let replayed = 0

  for (const rel of corpus) {
    const frames = loadUpdates(rel)
    if (!frames) {
      t.diagnostic(`skipping missing evidence corpus: ${rel}`)
      continue
    }
    for (const frame of frames) {
      for (const normalized of normalizeUpdate(frame)) {
        replayed += 1
        const env = redactNormalizedEvent(normalized, { workspaceRoot: REPO_ROOT })
        const payloadJson = JSON.stringify(env.payload)
        const context = `${rel} ${env.kind}`

        assert.equal(
          /NotificationTimeoutSeconds|WaitMsBeforeAsync|-Seconds 120|Run 120 second/.test(payloadJson),
          false,
          `${context}: command arguments`,
        )
        assert.equal(/rawInput|rawOutput|contentText|"raw"/.test(payloadJson), false, `${context}: raw payload`)
        assert.equal(payloadJson.includes('dsh-workspace'), false, `${context}: absolute workspace path`)
        assert.ok(
          Buffer.byteLength(payloadJson, 'utf8') <= MAX_FIELD_BYTES * 3,
          `${context}: payload too large`,
        )
        if (env.kind !== 'message') {
          assert.equal(
            /READONLY_CANARY|ALLOW_TEST/.test(payloadJson),
            false,
            `${context}: canary in non-message payload`,
          )
        }
        if (env.kind === 'thought') assert.equal('text' in env.payload, false, `${context}: thought text`)
      }
    }
  }

  assert.ok(replayed > 50, `expected a meaningful replay, got ${replayed}`)
  t.diagnostic(`normalized+redacted ${replayed} events`)
})

// ---------------------------------------------------------------------------
// Static security constraints
// ---------------------------------------------------------------------------

test('redact.mjs is dependency-free, credential-blind, and pure', () => {
  const src = fs.readFileSync(path.join(PLUGIN_ROOT, 'lib', 'redact.mjs'), 'utf8')
  const specifiers = [...src.matchAll(/^import\s.+?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])

  assert.ok(specifiers.length <= 1, `unexpected imports: ${specifiers.join(', ')}`)
  for (const spec of specifiers) assert.match(spec, /^node:/)

  assert.doesNotMatch(src, /\brequire\s*\(/)
  assert.doesNotMatch(src, /process\.env/)
  assert.doesNotMatch(src, /node:fs|node:child_process|node:net|node:http|node:https/)
  assert.doesNotMatch(src, /\beval\s*\(|new\s+Function\s*\(/)
})

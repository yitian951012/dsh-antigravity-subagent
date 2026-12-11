/**
 * P1-C / P1-D contract tests: real ACP provider + fake ACP child (fake `agy acp`).
 *
 * What is under test — the *installed, pinned* `@deepseek-ai/dsh-subagent-acp` provider
 * (`lib/index.js`, version 0.2.3-alpha.3). The provider is driven through its real
 * `SubagentProvider.start()` seam; its child is a fake ACP server over real stdio
 * JSON-RPC (see tests/fake-acp.mjs + tests/fixtures/fake-agy.mjs). The four seam helpers
 * the provider imports from `@deepseek-ai/dsh-subagent` (peer dependency not installed
 * here) are test doubles in tests/fixtures/peer/ — documented there with the source
 * lines they mirror. No DSH session, no Antigravity auth, no model quota, no network.
 *
 * Contracts asserted here are the ones PLAN.md §7 P1-C/P1-D requires:
 *  - success/cancel at the provider boundary, protocol-level `session/cancel`;
 *  - permission reject/allow decisions as fixed diagnostic facts;
 *  - two concurrent runs never share a session id, prompt, or cwd;
 *  - requested cwd reaches both the spawned process and ACP `session/new`;
 *  - the failure matrix (spawn, initialize, newSession, auth, protocol, early exit,
 *    permission refusal) produces the fixed `Subagent failure (...)` diagnostic with
 *    the right stage/category/stop-reason facts and leaks no path, credential, or task text.
 *
 * Run: `node --test tests/contracts.test.mjs` from dsh-antigravity-subagent/.
 * Artifacts (wire logs, spawn specs, results) go to the temp artifact dir reported by
 * each test's diagnostic and by `CONTRACTS_ARTIFACT_DIR` when set.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  PROVIDER_PACKAGE_DIR,
  createBench,
  failureLine,
  missingExecutable,
  resultText,
  waitForChildExit,
  wireEvents,
  wireRequests,
} from './fixtures/provider-harness.mjs'

/** Task content that must never appear in diagnostics. */
const PROMPT_MARKER = 'PROMPT_ONLY_MARKER_2c9f'
/** Credential-shaped string the fake child echoes into its stderr/error messages. */
const LEAK_SECRET = 'FAKE_AGY_SECRET_9f2b'
/** Tool title that must never surface in the subagent result or diagnostics. */
const TOOL_TITLE_SECRET = 'TOOL_TITLE_SECRET_77c1'

/** Fixed diagnostic text builder (mirrors provider src/run.ts failureDiagnostic). */
function fixedFailure({ stage, category, stopReason, exitCode }) {
  return failureLine({ stage, category, stopReason, exitCode })
}

function assertNoLeak(text, values) {
  for (const value of values) {
    assert.ok(
      !text.includes(value),
      `diagnostic leaked forbidden value ${JSON.stringify(value)}: ${text}`,
    )
  }
  // Path shapes differ per machine; the diagnostic contract is "no paths at all".
  assert.doesNotMatch(text, /[A-Za-z]:\\|\/Users\/|\/tmp\/|\/var\/|\/home\//, `diagnostic leaked a path: ${text}`)
  // Credential-shaped values never enter model-visible text.
  assert.doesNotMatch(text, /SECRET|TOKEN|PASSWORD|API_KEY/i, `diagnostic leaked a credential: ${text}`)
}

function assertProviderFailure(error, expected, forbidden = []) {
  assert.equal(error.name, 'AcpRunFailure')
  assert.equal(
    error.message,
    `subagent-acp: ${fixedFailure(expected)}`,
    `unexpected provider failure message: ${error.message}`,
  )
  assertNoLeak(error.message, forbidden)
}

function assertResultDiagnostic(result, expected, forbidden = []) {
  assert.equal(result.diagnostic, fixedFailure(expected), `unexpected result diagnostic: ${result.diagnostic}`)
  assertNoLeak(result.diagnostic, forbidden)
}

function requestByMethod(run, method) {
  return wireRequests(run).filter((entry) => entry.msg.method === method)
}

test('contract SUT: the pinned provider build under test is 0.2.3-alpha.3', () => {
  const providerPkg = JSON.parse(fs.readFileSync(path.join(PROVIDER_PACKAGE_DIR, 'package.json'), 'utf8'))
  const pluginPkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8'))
  assert.equal(providerPkg.version, pluginPkg.dependencies['@deepseek-ai/dsh-subagent-acp'])
  assert.ok(fs.existsSync(path.join(PROVIDER_PACKAGE_DIR, 'lib', 'index.js')))
})

test('ACP success: only assistant text crosses the result boundary; tool traffic stays out', async (t) => {
  const bench = await createBench({
    label: 'success',
    scenario: 'success',
    env: {
      FAKE_ACP_CHUNKS: JSON.stringify(['Hello ', 'from ', 'fake-agy']),
      FAKE_ACP_TOOL_TITLE: TOOL_TITLE_SECRET,
    },
  })
  t.after(() => bench.closeAll())
  t.diagnostic(`artifacts: ${bench.artifactDir}`)

  const cwd = bench.workspace('success')
  const run = await bench.start({ cwd, prompt: `Reply with the fixed text. ${PROMPT_MARKER}` })
  const result = await run.observe()

  assert.equal(result.stopReason, 'completed')
  assert.equal(resultText(result), 'Hello from fake-agy')
  assert.equal(result.diagnostic, undefined)
  assert.ok(!resultText(result).includes(TOOL_TITLE_SECRET), 'tool title leaked into output')

  // Tool updates are consumed but not surfaced; the prompt reached the child verbatim.
  assert.ok(wireEvents(run).some((event) => event.kind === 'tool-call'), 'fake child never emitted tool traffic')
  assert.equal(requestByMethod(run, 'session/prompt')[0].msg.params.prompt[0].text, `Reply with the fixed text. ${PROMPT_MARKER}`)

  await run.dispose()
})

test('ACP cancel: aborted, protocol session/cancel sent, child reaped well under 15s', async (t) => {
  const bench = await createBench({
    label: 'cancel',
    scenario: 'hold',
    env: { FAKE_ACP_CHUNKS: JSON.stringify(['partial-answer']) },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('cancel')
  const run = await bench.start({ cwd, prompt: `Long-running task ${PROMPT_MARKER}` })

  // Condition-based wait: the child writes a ready marker once the prompt turn started.
  await run.waitForReady()
  const startedAt = performance.now()
  run.abort()
  const result = await run.observe()
  const elapsedMs = performance.now() - startedAt

  assert.equal(result.stopReason, 'aborted')
  assert.equal(result.diagnostic, undefined)
  assert.ok(elapsedMs < 15_000, `cancellation took ${elapsedMs}ms (PLAN P1-C allows <=15s)`)
  assert.ok(resultText(result).includes('partial-answer'), 'partial answer was dropped on cancel')
  assert.ok(
    wireEvents(run).some((event) => event.kind === 'cancel-received'),
    'provider never sent the ACP session/cancel notification',
  )

  await run.dispose()
  assert.ok(await waitForChildExit(run, 5_000), 'fake agy child survived cancellation (orphan process)')
})

test('ACP permission reject: fixed policy/request/decision line and refusal stop', async (t) => {
  const bench = await createBench({
    label: 'permission-reject',
    scenario: 'permission',
    stopReason: 'refusal',
    env: {
      FAKE_ACP_TOOL_TITLE: TOOL_TITLE_SECRET,
      FAKE_ACP_PERMISSION_TOOL_KIND: 'edit',
      FAKE_ACP_PERMISSION_OPTIONS: JSON.stringify([
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
      ]),
    },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('permission-reject')
  const run = await bench.start({ cwd, prompt: `Edit the file? ${PROMPT_MARKER}` })
  const result = await run.observe()

  assert.equal(result.stopReason, 'refusal')
  assert.equal(
    result.diagnostic,
    'ACP unattended decision (policy: reject; request: edit; decision: denied)',
    `unexpected permission diagnostic: ${result.diagnostic}`,
  )
  assertNoLeak(result.diagnostic, [TOOL_TITLE_SECRET, cwd, PROMPT_MARKER, LEAK_SECRET])

  const outcomes = wireEvents(run).filter((event) => event.kind === 'permission-outcome')
  assert.equal(outcomes.length, 1)
  assert.equal(outcomes[0].outcome.outcome, 'cancelled')

  await run.dispose()
})

test('ACP permission allow: selects allow_once when it is the first allow option', async (t) => {
  const bench = await createBench({
    label: 'permission-allow',
    scenario: 'permission',
    stopReason: 'end_turn',
    permission: 'allow',
    env: {
      FAKE_ACP_PERMISSION_TOOL_KIND: 'edit',
      FAKE_ACP_PERMISSION_OPTIONS: JSON.stringify([
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
      ]),
    },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('permission-allow')
  const run = await bench.start({ cwd, prompt: `Edit the file? ${PROMPT_MARKER}` })
  const result = await run.observe()

  assert.equal(result.stopReason, 'completed')
  assert.equal(result.diagnostic, undefined)
  assert.ok(resultText(result).includes('allow-once'), `selected option not echoed: ${resultText(result)}`)

  const outcomes = wireEvents(run).filter((event) => event.kind === 'permission-outcome')
  assert.equal(outcomes[0].outcome.outcome, 'selected')
  assert.equal(outcomes[0].outcome.optionId, 'allow-once')

  await run.dispose()
})

test('KNOWN GAP: allow policy selects the first allow option, so allow_always outranks allow_once', async (t) => {
  // PLAN.md (P0-C acceptance and MVP criterion 10) expects `allow_once` to be preferred,
  // with allow_always only as a last resort. The shipped provider code does
  // `options.find(o => o.kind === 'allow_once' || o.kind === 'allow_always')` — the
  // first allow option in wire order wins. This test pins the observed behavior so the
  // mismatch is executable evidence for P1-C/D, not a silent assumption. It must be
  // updated deliberately (with a PLAN/DEC change) if the provider is fixed.
  const bench = await createBench({
    label: 'permission-allow-always-first',
    scenario: 'permission',
    stopReason: 'end_turn',
    permission: 'allow',
    env: {
      FAKE_ACP_PERMISSION_TOOL_KIND: 'edit',
      FAKE_ACP_PERMISSION_OPTIONS: JSON.stringify([
        { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
      ]),
    },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('permission-allow-always-first')
  const run = await bench.start({ cwd, prompt: `Edit the file? ${PROMPT_MARKER}` })
  const result = await run.observe()

  assert.equal(result.stopReason, 'completed')
  const outcomes = wireEvents(run).filter((event) => event.kind === 'permission-outcome')
  assert.equal(outcomes[0].outcome.outcome, 'selected')
  assert.equal(
    outcomes[0].outcome.optionId,
    'allow-always',
    'provider behavior changed: verify against PLAN P0-C/MVP#10 before updating this contract',
  )

  await run.dispose()
})

test('ACP permission allow without any allow option: denied, never a fabricated grant', async (t) => {
  const bench = await createBench({
    label: 'permission-allow-none',
    scenario: 'permission',
    stopReason: 'refusal',
    permission: 'allow',
    env: {
      FAKE_ACP_PERMISSION_TOOL_KIND: 'execute',
      FAKE_ACP_PERMISSION_OPTIONS: JSON.stringify([
        { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
        { optionId: 'reject-always', name: 'Reject always', kind: 'reject_always' },
      ]),
    },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('permission-allow-none')
  const run = await bench.start({ cwd, prompt: `Run the command? ${PROMPT_MARKER}` })
  const result = await run.observe()

  assert.equal(result.stopReason, 'refusal')
  assert.equal(
    result.diagnostic,
    'ACP unattended decision (policy: allow; request: execute; decision: denied)',
  )
  const outcomes = wireEvents(run).filter((event) => event.kind === 'permission-outcome')
  assert.equal(outcomes[0].outcome.outcome, 'cancelled')

  await run.dispose()
})

test('ACP permission + max_turn_requests: failure line, then fixed permission line, stopReason error', async (t) => {
  const bench = await createBench({
    label: 'permission-max-turns',
    scenario: 'permission',
    stopReason: 'max_turn_requests',
    env: {
      FAKE_ACP_TOOL_TITLE: TOOL_TITLE_SECRET,
      FAKE_ACP_PERMISSION_TOOL_KIND: 'edit',
      FAKE_ACP_PERMISSION_OPTIONS: JSON.stringify([
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
      ]),
    },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('permission-max-turns')
  const run = await bench.start({ cwd, prompt: `Edit the file? ${PROMPT_MARKER}` })
  const result = await run.observe()

  assert.equal(result.stopReason, 'error')
  const expected = [
    fixedFailure({ stage: 'prompt', category: 'remote-limit', stopReason: 'max_turn_requests' }),
    'ACP unattended decision (policy: reject; request: edit; decision: denied)',
  ].join('\n')
  assert.equal(result.diagnostic, expected, `unexpected diagnostic: ${result.diagnostic}`)
  assertNoLeak(result.diagnostic, [TOOL_TITLE_SECRET, cwd, PROMPT_MARKER])

  await run.dispose()
})

test('ACP concurrency: two runs keep separate sessions, prompts, and cwds', async (t) => {
  const bench = await createBench({
    label: 'concurrency',
    scenario: 'success',
    env: { FAKE_ACP_CHUNKS: JSON.stringify(['Hello from fake-agy']) },
  })
  t.after(() => bench.closeAll())

  const cwdA = bench.workspace('concurrency-a')
  const cwdB = bench.workspace('concurrency-b')
  const markerA = 'CONCURRENT_A_5d0e'
  const markerB = 'CONCURRENT_B_7f44'

  // Start both before awaiting either: the provider must keep per-run state only.
  const pendingA = bench.start({ cwd: cwdA, prompt: `Task A ${markerA}` })
  const pendingB = bench.start({ cwd: cwdB, prompt: `Task B ${markerB}` })
  const [runA, runB] = await Promise.all([pendingA, pendingB])

  const [resultA, resultB] = await Promise.all([runA.observe(), runB.observe()])

  assert.equal(resultA.stopReason, 'completed')
  assert.equal(resultB.stopReason, 'completed')
  assert.ok(resultText(resultA).includes('Hello from fake-agy'))
  assert.ok(resultText(resultB).includes('Hello from fake-agy'))

  const promptsA = wireEvents(runA).filter((event) => event.kind === 'prompt')
  const promptsB = wireEvents(runB).filter((event) => event.kind === 'prompt')
  assert.equal(promptsA.length, 1)
  assert.equal(promptsB.length, 1)
  assert.ok(promptsA[0].text.includes(markerA))
  assert.ok(!promptsA[0].text.includes(markerB), 'child A received child B\'s prompt')
  assert.ok(promptsB[0].text.includes(markerB))
  assert.ok(!promptsB[0].text.includes(markerA), 'child B received child A\'s prompt')

  assert.notEqual(promptsA[0].sessionId, promptsB[0].sessionId, 'two runs shared an ACP session id')
  assert.notEqual(runA.spawn.pid, runB.spawn.pid, 'two runs shared a child process')
  assert.equal(runA.spawn.cwd, cwdA)
  assert.equal(runB.spawn.cwd, cwdB)

  const sessionsA = wireEvents(runA).filter((event) => event.kind === 'session')
  const sessionsB = wireEvents(runB).filter((event) => event.kind === 'session')
  assert.equal(sessionsA.length, 1)
  assert.equal(sessionsB.length, 1)
  assert.equal(sessionsA[0].cwd, cwdA)
  assert.equal(sessionsB[0].cwd, cwdB)

  await Promise.all([runA.dispose(), runB.dispose()])
})

test('ACP cwd: the requested workspace reaches both the process and ACP session/new', async (t) => {
  const bench = await createBench({ label: 'cwd', scenario: 'success' })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('cwd with spaces/capsule')
  const run = await bench.start({ cwd, prompt: `Report the cwd. ${PROMPT_MARKER}` })
  const result = await run.observe()

  assert.equal(result.stopReason, 'completed')
  assert.equal(run.spawn.cwd, cwd)
  const sessionRequest = requestByMethod(run, 'session/new')[0]
  assert.equal(sessionRequest.msg.params.cwd, cwd)
  const started = wireEvents(run).find((event) => event.kind === 'child-cwd')
  assert.equal(fs.realpathSync(started.cwd), fs.realpathSync(cwd), 'fake child process.cwd() differed from the requested cwd')

  await run.dispose()
})

test('P1-D spawn failure: fixed process/process-start diagnostic, no path leak', async (t) => {
  const missing = missingExecutable('missing-agy')
  const bench = await createBench({ label: 'spawn-failure', command: missing })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('spawn-failure')
  const { error, spawn } = await bench.startFailing({ cwd, prompt: `Never spawns ${PROMPT_MARKER}` })

  assertProviderFailure(error, { stage: 'process', category: 'process-start' }, [missing, cwd, PROMPT_MARKER])
  assert.equal(spawn?.pid, undefined, 'a child process was spawned despite the missing executable')
  assert.equal(bench.warnings.length > 0, true, 'provider never reported the spawn failure to the host sink')
})

test('P1-D initialize failure: fixed initialize/process-exit diagnostic with the exit code', async (t) => {
  const bench = await createBench({
    label: 'initialize-failure',
    scenario: 'initialize-error',
    env: { FAKE_ACP_ERROR_SECRET: LEAK_SECRET },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('initialize-failure')
  const { error, spawn } = await bench.startFailing({ cwd, prompt: `Initialize fails ${PROMPT_MARKER}` })

  assertProviderFailure(error, { stage: 'initialize', category: 'process-exit', exitCode: 3 }, [LEAK_SECRET, cwd, PROMPT_MARKER])
  assert.ok(spawn, 'expected a spawned child for the initialize failure')
  assert.ok(await bench.waitForSpawnExit(spawn, 5_000), 'child was not reaped after initialize failure')
})

test('P1-D newSession failure: fixed new-session/process-exit diagnostic', async (t) => {
  const bench = await createBench({
    label: 'new-session-failure',
    scenario: 'new-session-error',
    env: { FAKE_ACP_ERROR_SECRET: LEAK_SECRET },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('new-session-failure')
  const { error } = await bench.startFailing({ cwd, prompt: `New session fails ${PROMPT_MARKER}` })

  assertProviderFailure(error, { stage: 'new-session', category: 'process-exit', exitCode: 4 }, [LEAK_SECRET, cwd, PROMPT_MARKER])
})

test('P1-D auth missing: fixed new-session/process-exit, child auth text and token never leak', async (t) => {
  const bench = await createBench({
    label: 'auth-missing',
    scenario: 'new-session-auth',
    env: { FAKE_ACP_ERROR_SECRET: LEAK_SECRET },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('auth-missing')
  const { error } = await bench.startFailing({ cwd, prompt: `Needs auth ${PROMPT_MARKER}` })

  assertProviderFailure(error, { stage: 'new-session', category: 'process-exit', exitCode: 4 }, [
    LEAK_SECRET,
    cwd,
    PROMPT_MARKER,
    'oauth',
  ])
})

test('P1-D protocol violation: a session without an id maps to new-session/protocol', async (t) => {
  const bench = await createBench({ label: 'protocol-no-session-id', scenario: 'session-no-id' })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('protocol-no-session-id')
  const { error, spawn } = await bench.startFailing({ cwd, prompt: `No session id ${PROMPT_MARKER}` })

  assertProviderFailure(error, { stage: 'new-session', category: 'protocol' }, [cwd, PROMPT_MARKER])
  assert.ok(spawn, 'expected a spawned child for the protocol violation')
  assert.ok(await bench.waitForSpawnExit(spawn, 5_000), 'child was not reaped after protocol violation')
})

test('P1-D protocol garbage: malformed child output maps to initialize/process-exit', async (t) => {
  const bench = await createBench({ label: 'protocol-garbage', scenario: 'protocol-garbage' })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('protocol-garbage')
  const { error } = await bench.startFailing({ cwd, prompt: `Garbage wire ${PROMPT_MARKER}` })

  assertProviderFailure(error, { stage: 'initialize', category: 'process-exit', exitCode: 5 }, [cwd, PROMPT_MARKER])
})

test('P1-D early exit: a child exiting before initialize maps to initialize/process-exit', async (t) => {
  const bench = await createBench({ label: 'early-exit', scenario: 'early-exit' })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('early-exit')
  const { error } = await bench.startFailing({ cwd, prompt: `Never speaks ${PROMPT_MARKER}` })

  assertProviderFailure(error, { stage: 'initialize', category: 'process-exit', exitCode: 7 }, [cwd, PROMPT_MARKER])
})

test('P1-D prompt failure: result errors with fixed process diagnostic, partial text kept, no task leak', async (t) => {
  const bench = await createBench({
    label: 'prompt-failure',
    scenario: 'prompt-error',
    env: {
      FAKE_ACP_CHUNKS: JSON.stringify(['partial-answer']),
      FAKE_ACP_ERROR_SECRET: LEAK_SECRET,
    },
  })
  t.after(() => bench.closeAll())

  const cwd = bench.workspace('prompt-failure')
  const run = await bench.start({ cwd, prompt: `Prompt fails ${PROMPT_MARKER}` })
  const result = await run.observe()

  assert.equal(result.stopReason, 'error')
  assert.equal(resultText(result), 'partial-answer', 'partial assistant text was dropped on prompt failure')
  assertResultDiagnostic(result, { stage: 'process', category: 'process-exit', exitCode: 6 }, [
    LEAK_SECRET,
    cwd,
    PROMPT_MARKER,
  ])

  await run.dispose()
})

test('P1-D invalid cwd: configuration failure before spawn, no path in the message', async (t) => {
  const bench = await createBench({ label: 'invalid-cwd', scenario: 'success' })
  t.after(() => bench.closeAll())

  const cwd = path.join(bench.artifactDir, 'missing-workspace')
  const { error, spawn } = await bench.startFailing({ cwd, prompt: `Bad cwd ${PROMPT_MARKER}` })

  assertProviderFailure(error, { stage: 'initialize', category: 'configuration' }, [cwd, PROMPT_MARKER])
  assert.equal(spawn, undefined, 'a child was spawned despite the invalid cwd')
})

test('ACP stopReason mapping table matches the documented closed union', async (t) => {
  const cases = [
    { server: 'end_turn', harness: 'completed', diagnostic: undefined },
    { server: 'max_tokens', harness: 'max-tokens', diagnostic: undefined },
    { server: 'refusal', harness: 'refusal', diagnostic: undefined },
    { server: 'cancelled', harness: 'aborted', diagnostic: undefined },
    {
      server: 'max_turn_requests',
      harness: 'error',
      diagnostic: fixedFailure({ stage: 'prompt', category: 'remote-limit', stopReason: 'max_turn_requests' }),
    },
  ]

  for (const item of cases) {
    const bench = await createBench({ label: `stop-${item.server}`, scenario: 'success', stopReason: item.server })
    try {
      const cwd = bench.workspace(`stop-${item.server}`)
      const run = await bench.start({ cwd, prompt: `Stop reason ${item.server} ${PROMPT_MARKER}` })
      const result = await run.observe()
      assert.equal(result.stopReason, item.harness, `stopReason ${item.server} mapped to ${result.stopReason}`)
      assert.equal(result.diagnostic, item.diagnostic, `stopReason ${item.server} diagnostic mismatch: ${result.diagnostic}`)
      await run.dispose()
    } finally {
      await bench.closeAll()
    }
  }
})

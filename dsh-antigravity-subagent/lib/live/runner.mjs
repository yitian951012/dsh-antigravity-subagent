/**
 * lib/live/runner.mjs — owns one `agy acp` child process per run (contract §3).
 *
 * Why this exists: the official provider runs agy for a *tool call* and drops the
 * stream. The observation surface needs a session it can watch, so this module speaks
 * ACP v1 (JSON-RPC over NDJSON on stdio) itself and funnels every `session/update`
 * through lib/acp/normalize.mjs into the run store.
 *
 * Read-only by construction:
 *  - `spawn()` only, `shell: false`, `windowsHide: true`; the prompt is sent as an
 *    ACP message on stdin, never as an argv entry.
 *  - The child environment is an allowlist. Credentials are not read, inlined,
 *    forwarded or logged; authentication stays in agy's own keyring.
 *  - `session/request_permission` is *always* answered `{outcome:{outcome:'cancelled'}}`.
 *    There is no code path here that answers with an allow, and no human is prompted.
 *  - Agent error text is never copied into run state: a failure is described by this
 *    module's own words (plus the numeric JSON-RPC code), so a credential echoed by
 *    agy cannot reach the panel through `run.failure`.
 *
 * Cancellation is a ladder, because a hung agent is the normal failure mode:
 *   `session/cancel` → 5s → close stdin → 3s → kill the process tree (`taskkill /T /F`).
 * The run's status is `cancelling` throughout and `cancelled` when it settles; a run
 * timeout takes the same ladder but settles as `failed/timeout` instead.
 *
 * Failure categories (contract §3 in **bold**, extras documented):
 *   **spawn/AGY_NOT_FOUND**, spawn/AGY_PERMISSION_DENIED, spawn/AGY_SPAWN_FAILED,
 *   **handshake/handshake_timeout**, handshake/authentication,
 *   **protocol/protocol**, prompt/process_exit, prompt/timeout.
 */

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

import { createNormalizer } from '../acp/normalize.mjs'

export const DEFAULT_MODEL = 'gemini-4-hydrogen-high'
export const DEFAULT_TIMEOUT_MS = 600_000
export const DEFAULT_HANDSHAKE_TIMEOUT_MS = 15_000
/** Contract §3: wait this long for the agent to honour `session/cancel`. */
export const DEFAULT_CANCEL_GRACE_MS = 5_000
/** Contract §3: then close stdin and wait this long before killing the tree. */
export const DEFAULT_STDIN_CLOSE_GRACE_MS = 3_000
/** How long a successfully finished agent gets to exit after stdin closes. */
const DEFAULT_EXIT_GRACE_MS = 1_000
export const PROTOCOL_VERSION = 1

const MAX_STDERR_BYTES = 8 * 1024
const MAX_FAILURE_MESSAGE = 600
const NODE_SCRIPT_RE = /\.(?:mjs|cjs|js)$/i

/**
 * The child gets only what a CLI needs to start and find its own keyring. Anything
 * else — API keys, cloud credentials, CI tokens — stays in the parent process.
 * Keep in sync with scripts/agy-headless.mjs, which applies the same policy.
 */
export const AGY_ENV_ALLOWLIST = new Set(
  [
    'PATH',
    'PATHEXT',
    'SystemRoot',
    'SystemDrive',
    'WINDIR',
    'TEMP',
    'TMP',
    'HOME',
    'HOMEDRIVE',
    'HOMEPATH',
    'USERPROFILE',
    'LOCALAPPDATA',
    'APPDATA',
    'PROGRAMDATA',
    'PROGRAMFILES',
    'PROGRAMFILES(X86)',
    'COMMONPROGRAMFILES',
    'COMMONPROGRAMFILES(X86)',
    'OS',
    'PROCESSOR_ARCHITECTURE',
    'PROCESSOR_IDENTIFIER',
    'NUMBER_OF_PROCESSORS',
    'USERNAME',
    'USERDOMAIN',
    'LOGONSERVER',
    'SESSIONNAME',
    'COMPUTERNAME',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TZ',
    'TERM',
    'COLORTERM',
    'NO_COLOR',
    'FORCE_COLOR',
    'XDG_CONFIG_HOME',
    'XDG_CACHE_HOME',
    'XDG_DATA_HOME',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
  ].map((key) => key.toUpperCase()),
)

/**
 * Build the child env: the allowlisted slice of the parent env, then explicit
 * overrides. Overrides are the caller's decision (the tests use them to configure a
 * fake agent); credential-bearing overrides must never be passed by the host.
 *
 * @param {Record<string, unknown>} [overrides]
 * @param {Record<string, unknown>} [source] defaults to `process.env`
 */
export function buildChildEnv(overrides = {}, source = process.env) {
  const env = {}
  for (const [key, value] of Object.entries(source ?? {})) {
    if (value === undefined || value === null) continue
    if (AGY_ENV_ALLOWLIST.has(key.toUpperCase())) env[key] = String(value)
  }
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === undefined || value === null) continue
    env[key] = String(value)
  }
  return env
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

class TurnError extends Error {
  constructor(stage, category, message) {
    super(message)
    this.name = 'TurnError'
    this.stage = stage
    this.category = category
  }
}

const trivially = (value, fallback, min) =>
  Number.isFinite(value) && value >= min ? Math.trunc(value) : fallback

function truncate(text, max) {
  if (typeof text !== 'string') return ''
  return text.length <= max ? text : `${text.slice(0, max)}…`
}

function makeDeferred() {
  let resolve
  const promise = new Promise((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function looksLikePath(candidate) {
  return (
    path.isAbsolute(candidate) ||
    candidate.startsWith('.') ||
    candidate.includes('\\') ||
    candidate.includes('/')
  )
}

/**
 * Resolve what to actually spawn. A `.mjs/.cjs/.js` target is a test seam (the fake
 * ACP agent under tests/fixtures): it runs through the current Node binary. The
 * production path still spawns the native `agy` executable directly.
 */
function resolveCommand(agyPath) {
  const candidate = looksLikePath(agyPath) ? path.resolve(agyPath) : agyPath
  if (NODE_SCRIPT_RE.test(candidate)) return { command: process.execPath, args: [candidate] }
  return { command: candidate, args: [] }
}

function defaultAgyPath() {
  if (process.env.AGY_BIN) return process.env.AGY_BIN
  if (process.env.LOCALAPPDATA) {
    const candidate = path.join(
      process.env.LOCALAPPDATA,
      'agy',
      'bin',
      process.platform === 'win32' ? 'agy.exe' : 'agy',
    )
    if (fs.existsSync(candidate)) return candidate
  }
  return 'agy'
}

/** Map a synchronous/async spawn failure onto the contract's failure taxonomy. */
function spawnFailure(error) {
  const code = typeof error?.code === 'string' ? error.code : ''
  if (code === 'ENOENT') {
    return new TurnError(
      'spawn',
      'AGY_NOT_FOUND',
      'agy was not found (AGY_NOT_FOUND). Fix: install the Antigravity CLI, or pass `agyPath` / set AGY_BIN to the absolute path of agy.exe. This runner spawns without a shell, so a .cmd/.bat shim will not work.',
    )
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return new TurnError(
      'spawn',
      'AGY_PERMISSION_DENIED',
      'agy could not be executed (AGY_PERMISSION_DENIED). Fix: check the executable permission on the agy path; this runner never elevates privileges.',
    )
  }
  return new TurnError(
    'spawn',
    'AGY_SPAWN_FAILED',
    `agy could not be started${code === '' ? '' : ` (${code})`}. Fix: verify \`agyPath\` points at a runnable agy executable.`,
  )
}

/**
 * Turn a JSON-RPC error *response* into a run failure. The agent's message text is
 * deliberately not copied — it may echo credentials or prompt content; only the
 * numeric code survives.
 */
function rpcFailure(stage, error) {
  const code = Number.isFinite(error?.code) ? Math.trunc(error.code) : null
  const text = typeof error?.message === 'string' ? error.message : ''
  const looksLikeAuth = code === -32001 || /authenticat|sign[ -]?in|login required|credential/i.test(text)
  const failure = looksLikeAuth
    ? new TurnError(
        stage,
        'authentication',
        'agy rejected the request because it is not authenticated (AGY_NOT_AUTHENTICATED). Fix: run `agy` once interactively and sign in; this runner never reads, forwards or stores credentials.',
      )
    : new TurnError(
        stage,
        'protocol',
        `agy answered the ${stage === 'handshake' ? 'ACP handshake' : 'prompt turn'} with a JSON-RPC error (ACP protocol error). Fix: check \`agy --version\` and that the CLI speaks ACP v1; the run was stopped and no partial result is trusted.`,
      )
  if (code !== null) failure.rpcCode = code
  return failure
}

function authDetected(text) {
  return /not authenticated|authentication (?:required|failed)|sign[ -]?in|login required|credential/i.test(text)
}

/** Kill the whole process tree; `taskkill /T /F` on Windows, the group elsewhere. */
function terminateTree(child) {
  const pid = Number.isFinite(child?.pid) ? child.pid : null
  if (pid === null) return false

  if (process.platform === 'win32') {
    try {
      const result = spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], {
        stdio: 'ignore',
        windowsHide: true,
        shell: false,
      })
      if (!result.error && result.status === 0) return true
    } catch {
      /* fall through to child.kill */
    }
  } else {
    try {
      // The child is not spawned detached, so a negative pid is best-effort only.
      process.kill(-pid, 'SIGKILL')
      return true
    } catch {
      /* fall through to child.kill */
    }
  }

  try {
    child.kill('SIGKILL')
    return true
  } catch {
    return false
  }
}

function closeStdin(child) {
  const stdin = child?.stdin
  if (!stdin || stdin.destroyed || stdin.writableEnded) return
  try {
    stdin.end()
  } catch {
    /* the agent may already be gone; the exit path owns the rest */
  }
}

/** Accept a plain string or ACP content blocks, so both callers work. */
function promptText(value) {
  if (typeof value === 'string') return value.trim() === '' ? '' : value
  if (Array.isArray(value)) {
    let text = ''
    for (const block of value) {
      if (typeof block === 'string') text += block
      else if (block !== null && typeof block === 'object' && typeof block.text === 'string') text += block.text
    }
    return text.trim() === '' ? '' : text
  }
  return ''
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

/**
 * @param {{store:object, agyPath?:string, model?:string, cwdDefault?:string,
 *          timeoutMs?:number, permission?:string, handshakeTimeoutMs?:number,
 *          cancelGraceMs?:number, stdinCloseGraceMs?:number, exitGraceMs?:number,
 *          chunkWindowMs?:number, env?:Record<string,string>}} options
 */
export function createRunner(options = {}) {
  const store = options.store
  if (store === null || typeof store !== 'object' || typeof store.create !== 'function' || typeof store.append !== 'function') {
    throw new Error(
      'createRunner needs a run store. Fix: pass { store: createRunStore() } from lib/runs/store.mjs so runs are observable.',
    )
  }

  // §3 pins the read-only policy. `permission` is accepted for API compatibility, but
  // there is no allow path: answering anything else would silently turn this into a
  // write channel, so an unsupported value is a configuration error, not a downgrade.
  const permission = options.permission === undefined ? 'reject' : options.permission
  if (permission !== 'reject') {
    throw new Error(
      `unsupported permission policy '${permission}'. Fix: this runner only supports 'reject'; every ACP permission request is answered cancelled and no human is prompted.`,
    )
  }

  const model = typeof options.model === 'string' && options.model !== '' ? options.model : DEFAULT_MODEL
  const cwdDefault = typeof options.cwdDefault === 'string' && options.cwdDefault !== '' ? options.cwdDefault : process.cwd()
  const defaultTimeoutMs = trivially(options.timeoutMs, DEFAULT_TIMEOUT_MS, 1)
  const handshakeTimeoutMs = trivially(options.handshakeTimeoutMs, DEFAULT_HANDSHAKE_TIMEOUT_MS, 1)
  const cancelGraceMs = trivially(options.cancelGraceMs, DEFAULT_CANCEL_GRACE_MS, 0)
  const stdinCloseGraceMs = trivially(options.stdinCloseGraceMs, DEFAULT_STDIN_CLOSE_GRACE_MS, 0)
  const exitGraceMs = trivially(options.exitGraceMs, DEFAULT_EXIT_GRACE_MS, 0)
  const chunkWindowMs = Number.isFinite(options.chunkWindowMs) ? options.chunkWindowMs : undefined
  const agyPath = typeof options.agyPath === 'string' && options.agyPath !== '' ? options.agyPath : defaultAgyPath()
  const extraEnv = options.env ?? {}

  /** @type {Map<string, object>} */
  const active = new Map()
  let disposed = false

  // --- timers --------------------------------------------------------------

  function addTimer(record, timer) {
    record.timers.add(timer)
    return timer
  }

  function clearTimers(record) {
    for (const timer of record.timers) clearTimeout(timer)
    record.timers.clear()
  }

  // --- store writes --------------------------------------------------------

  function appendAll(runId, events) {
    if (!Array.isArray(events) || events.length === 0) return
    for (const event of events) {
      try {
        store.append(runId, event)
      } catch {
        // The store is defensive already; one frame must never break the stream.
      }
    }
  }

  // --- outcomes ------------------------------------------------------------

  function endedOutcome(record) {
    if (record.stopReason === 'cancelled') return { status: 'cancelled', stopReason: 'cancelled', failure: null }
    return { status: 'ended', stopReason: record.stopReason ?? null, failure: null }
  }

  function settledOutcome(record) {
    if (record.cancelReason === 'timeout') {
      const stage = record.phase === 'handshake' || record.phase === 'spawn' ? record.phase : 'prompt'
      const phaseLabel = stage === 'spawn' ? 'process start' : stage === 'handshake' ? 'ACP handshake' : 'prompt turn'
      return {
        status: 'failed',
        stopReason: record.stopReason,
        failure: {
          stage,
          category: 'timeout',
          message: `agy did not finish the ${phaseLabel} within ${record.timeoutMs}ms (AGY_TIMEOUT). Fix: raise timeoutMs for long tasks or split the prompt; the process tree was terminated, so no further events will arrive.`,
        },
      }
    }
    return { status: 'cancelled', stopReason: record.stopReason ?? 'cancelled', failure: null }
  }

  function failedOutcome(record, error) {
    const stage = typeof error?.stage === 'string' ? error.stage : 'protocol'
    const category = typeof error?.category === 'string' ? error.category : 'protocol'
    const message = typeof error?.message === 'string' && error.message !== ''
      ? truncate(error.message, MAX_FAILURE_MESSAGE)
      : 'the ACP run failed without a diagnostic. Fix: retry with `--verbose` logging and check `agy --version`.'
    const failure = { stage, category, message }
    if (Number.isFinite(error?.rpcCode)) failure.code = Math.trunc(error.rpcCode)
    return { status: 'failed', stopReason: record.stopReason, failure }
  }

  // --- process lifecycle ---------------------------------------------------

  function failPending(record, error) {
    for (const [id, pending] of record.pending) {
      record.pending.delete(id)
      try {
        pending.reject(error)
      } catch {
        /* the awaiter may already be gone */
      }
    }
  }

  function waitForExit(record, timeoutMs) {
    if (record.childExited || record.child === null) return Promise.resolve(true)
    const child = record.child
    return new Promise((resolve) => {
      let settled = false
      const onExit = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(true)
      }
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        child.removeListener('exit', onExit)
        resolve(false)
      }, timeoutMs)
      child.once('exit', onExit)
    })
  }

  /**
   * Make sure the child is really gone. A successful run gets a short grace period to
   * exit on stdin EOF (so we do not taskkill a healthy teardown); every other outcome
   * is terminated. `done` resolves only after this, which is what makes "no agy left
   * behind" an assertion a test can make without sleeping.
   */
  async function reap(record, status) {
    const child = record.child
    if (child === null) return
    closeStdin(child)
    if (status === 'ended') {
      const exited = await waitForExit(record, exitGraceMs)
      if (!exited) terminateTree(child)
      await waitForExit(record, 1_000)
      return
    }
    if (!record.childExited) terminateTree(child)
    await waitForExit(record, 1_000)
  }

  function finish(record, outcome) {
    if (record.settled) return
    record.settled = true
    record.phase = 'done'

    clearTimers(record)
    if (record.unsubscribe !== null) {
      record.unsubscribe()
      record.unsubscribe = null
    }
    if (record.detachSignal !== null) {
      record.detachSignal()
      record.detachSignal = null
    }

    // Release coalesced text *before* the terminal transition: a poller that sees
    // `ended` must already be able to read the last words of the turn.
    appendAll(record.runId, record.normalizer.flush())
    record.normalizer.dispose()
    failPending(record, new TurnError('protocol', 'protocol', 'the run finished before agy answered.'))

    store.setStatus(
      record.runId,
      outcome.status,
      outcome.failure === null || outcome.failure === undefined ? undefined : { failure: outcome.failure },
    )
    active.delete(record.runId)

    const settle = reap(record, outcome.status)
      .catch(() => {})
      .then(() => {
        record.result.resolve({
          runId: record.runId,
          status: outcome.status,
          stopReason: outcome.stopReason ?? null,
          failure: outcome.failure ?? null,
        })
      })
    void settle
  }

  // --- wire ----------------------------------------------------------------

  function write(record, message) {
    const stdin = record.child?.stdin
    if (!stdin || stdin.destroyed || stdin.writableEnded) {
      throw new TurnError(
        'protocol',
        'protocol',
        'agy stdio closed before the request could be written (ACP transport error). Fix: check that `agy acp` still starts; the run was stopped.',
      )
    }
    try {
      stdin.write(`${JSON.stringify(message)}\n`)
    } catch (error) {
      throw new TurnError(
        'protocol',
        'protocol',
        `could not write to agy stdin: ${truncate(String(error?.message ?? error), 160)}. Fix: check the agy process state and retry.`,
      )
    }
  }

  function stageOf(record) {
    return record.phase === 'handshake' ? 'handshake' : 'prompt'
  }

  function sendRequest(record, method, params, stage, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (record.settled) {
        reject(new TurnError(stage, 'protocol', 'the run already finished.'))
        return
      }
      if (record.child === null || record.childExited) {
        reject(
          new TurnError(
            stage,
            'protocol',
            `agy exited before answering ${method} (ACP transport error). Fix: check \`agy --version\` and sign-in state; the run was stopped.`,
          ),
        )
        return
      }

      const id = record.nextRequestId
      record.nextRequestId += 1
      let timer = null
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timer = setTimeout(() => {
          const pending = record.pending.get(id)
          if (pending === undefined) return
          record.pending.delete(id)
          pending.reject(
            stage === 'handshake'
              ? new TurnError(
                  'handshake',
                  'handshake_timeout',
                  `agy did not answer the ACP handshake within ${Math.round(timeoutMs)}ms (AGY_HANDSHAKE_TIMEOUT). Fix: run \`agy --version\` / \`agy acp\` by hand to check the CLI and sign-in state; raise handshakeTimeoutMs only on a genuinely slow machine.`,
                )
              : new TurnError(
                  stage,
                  'timeout',
                  `agy did not answer ${method} within ${Math.round(timeoutMs)}ms (AGY_TIMEOUT). Fix: raise timeoutMs or split the prompt.`,
                ),
          )
        }, timeoutMs)
      }

      record.pending.set(id, {
        stage,
        resolve(value) {
          if (timer !== null) clearTimeout(timer)
          resolve(value)
        },
        reject(error) {
          if (timer !== null) clearTimeout(timer)
          reject(error)
        },
      })

      try {
        write(record, { jsonrpc: '2.0', id, method, params })
      } catch (error) {
        record.pending.delete(id)
        if (timer !== null) clearTimeout(timer)
        reject(error)
      }
    })
  }

  function handleAgentRequest(record, message) {
    // §3 read-only policy: never allow, never prompt a human. Everything is cancelled.
    if (message.method === 'session/request_permission') {
      try {
        write(record, { jsonrpc: '2.0', id: message.id, result: { outcome: { outcome: 'cancelled' } } })
      } catch {
        /* the agent is going away anyway */
      }
      return
    }
    try {
      write(record, {
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32601, message: `unsupported client method ${truncate(message.method, 80)}` },
      })
    } catch {
      /* the agent is going away anyway */
    }
  }

  function handleLine(record, rawLine) {
    if (record.settled) return
    const text = String(rawLine).replace(/^\uFEFF/, '').trim()
    if (text === '') return

    let message
    try {
      message = JSON.parse(text)
    } catch {
      finish(
        record,
        failedOutcome(
          record,
          new TurnError(
            'protocol',
            'protocol',
            'agy wrote a line on stdout that is not JSON (ACP stream error). Fix: verify the agy version speaks ACP v1 and does not print banners on stdout; the run was stopped, so no partial result is trusted.',
          ),
        ),
      )
      return
    }
    if (message === null || typeof message !== 'object' || Array.isArray(message)) {
      finish(
        record,
        failedOutcome(
          record,
          new TurnError('protocol', 'protocol', 'agy wrote a non-object JSON value on stdout (ACP stream error). Fix: check the agy version.'),
        ),
      )
      return
    }

    // Response to one of our requests.
    if (message.id !== undefined && (message.result !== undefined || message.error !== undefined)) {
      const pending = record.pending.get(message.id)
      if (pending === undefined) return // late answer to a request that already timed out
      record.pending.delete(message.id)
      if (message.error !== undefined) {
        pending.reject(rpcFailure(pending.stage, message.error))
        return
      }
      pending.resolve(message.result === undefined ? {} : message.result)
      return
    }

    if (typeof message.method !== 'string') return

    // Agent → client request (has an id): permission and unsupported capability calls.
    if (message.id !== undefined) {
      handleAgentRequest(record, message)
      return
    }

    if (message.method === 'session/update') {
      appendAll(record.runId, record.normalizer.normalizeUpdate(message.params))
      return
    }
    // Unknown notification: ignore. agy self-updates and adds kinds; normalize already
    // surfaces an unknown `sessionUpdate` kind as a visible notice.
  }

  // --- cancellation ladder -------------------------------------------------

  function startLadder(record) {
    const stepCloseStdin = () => {
      if (record.settled) return
      closeStdin(record.child)
      const timer = setTimeout(() => {
        if (record.settled) return
        if (!record.childExited) terminateTree(record.child)
        finish(record, settledOutcome(record))
      }, stdinCloseGraceMs)
      addTimer(record, timer)
    }

    // Nothing was negotiated yet, so there is no session to cancel politely.
    if (record.sessionId === null) {
      stepCloseStdin()
      return
    }

    const grace = setTimeout(() => {
      if (record.settled) return
      stepCloseStdin()
    }, cancelGraceMs)
    addTimer(record, grace)
  }

  function requestCancel(record) {
    if (record.settled) return
    if (record.cancelReason === null) record.cancelReason = 'user'
    if (record.ladderStarted) return
    record.ladderStarted = true

    // Step 1: ask the agent to stop. A cancelled outcome still arrives as a normal
    // `session/prompt` response with `stopReason: 'cancelled'` when agy cooperates.
    if (record.sessionId !== null && record.child !== null && !record.childExited) {
      try {
        write(record, { jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: record.sessionId } })
      } catch {
        /* the ladder's next step will notice the process is gone */
      }
    }
    startLadder(record)
  }

  function armRunTimeout(record, timeoutMs) {
    const timer = setTimeout(() => {
      if (record.settled) return
      // `store.cancel` is the single cancellation door: it flips the status to
      // `cancelling` and fires our onCancel handler, which runs the ladder.
      if (record.cancelReason === null) record.cancelReason = 'timeout'
      store.cancel(record.runId)
    }, timeoutMs)
    addTimer(record, timer)
  }

  // --- ACP turn ------------------------------------------------------------

  function spawnAgent(record) {
    return new Promise((resolve, reject) => {
      const { command, args } = resolveCommand(agyPath)
      const argv = [...args, '--model', model, 'acp', '--sandbox', '--disable-telemetry']

      let child
      try {
        child = spawn(command, argv, {
          cwd: record.workspace,
          env: buildChildEnv(extraEnv),
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        })
      } catch (error) {
        reject(spawnFailure(error))
        return
      }

      record.child = child
      record.pid = Number.isFinite(child.pid) ? child.pid : null

      let spawnSettled = false
      child.once('spawn', () => {
        if (spawnSettled) return
        spawnSettled = true
        // A cancel that landed while we were spawning already finished the run.
        if (record.settled) {
          terminateTree(child)
          return
        }
        resolve()
      })
      child.once('error', (error) => {
        record.childExited = true
        if (!spawnSettled) {
          spawnSettled = true
          reject(spawnFailure(error))
          return
        }
        failPending(
          record,
          new TurnError(stageOf(record), 'process_exit', 'agy stopped unexpectedly after start (transport error). Fix: check `agy --version` and retry; the run was stopped.'),
        )
      })
      child.once('exit', (code, signal) => {
        record.childExited = true
        record.exitInfo = { code, signal }
        failPending(
          record,
          authDetected(record.stderr)
            ? new TurnError(
                stageOf(record),
                'authentication',
                'agy exited because it is not authenticated (AGY_NOT_AUTHENTICATED). Fix: run `agy` once interactively and sign in; this runner never reads, forwards or stores credentials.',
              )
            : new TurnError(
                stageOf(record),
                'process_exit',
                `agy exited (code ${code ?? 'none'}${signal ? `, signal ${signal}` : ''}) before the turn finished. Fix: check \`agy --version\` and the sign-in state, then retry.`,
              ),
        )
      })

      // A failed write to a dead child emits on the stream; it must never crash the host.
      child.stdin?.on('error', () => {})
      child.stdout?.on('error', () => {})
      child.stderr?.on('error', () => {})

      const stdout = readline.createInterface({ input: child.stdout, crlfDelay: Infinity })
      stdout.on('line', (line) => handleLine(record, line))
      stdout.on('error', () => {})

      child.stderr.on('data', (chunk) => {
        // Kept for classification only and never surfaced: stderr may echo prompts or
        // credentials. Capped so a chatty agent cannot grow the run's memory.
        if (record.stderr.length >= MAX_STDERR_BYTES) return
        record.stderr += String(chunk).slice(0, MAX_STDERR_BYTES - record.stderr.length)
      })
    })
  }

  async function handshake(record) {
    record.phase = 'handshake'
    const deadlineAt = Date.now() + handshakeTimeoutMs
    const remaining = () => Math.max(1, deadlineAt - Date.now())

    await sendRequest(
      record,
      'initialize',
      {
        protocolVersion: PROTOCOL_VERSION,
        // Advertise no filesystem/terminal write access: the panel is read-only and a
        // capability we do not implement must not be offered to the agent.
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      },
      'handshake',
      remaining(),
    )

    const created = await sendRequest(
      record,
      'session/new',
      { cwd: record.workspace, mcpServers: [] },
      'handshake',
      remaining(),
    )

    const sessionId =
      created !== null && typeof created === 'object' && typeof created.sessionId === 'string' && created.sessionId !== ''
        ? created.sessionId
        : null
    if (sessionId === null) {
      throw new TurnError(
        'handshake',
        'protocol',
        'agy answered session/new without a sessionId (ACP protocol error). Fix: check `agy --version`; the session was never opened, so nothing was streamed.',
      )
    }
    record.sessionId = sessionId
    store.patch(record.runId, { acpSessionId: sessionId })
  }

  async function runTurn(record) {
    armRunTimeout(record, record.timeoutMs)
    try {
      await spawnAgent(record)
      if (record.settled) return

      await handshake(record)
      if (record.settled) return

      if (record.cancelReason === null) {
        record.phase = 'prompt'
        store.setStatus(record.runId, 'running')
        // The prompt travels as an ACP message on stdin — never as an argv entry — so
        // it does not show up in a process list.
        const result = await sendRequest(
          record,
          'session/prompt',
          { sessionId: record.sessionId, prompt: [{ type: 'text', text: record.prompt }] },
          'prompt',
          undefined,
        )
        record.stopReason = result !== null && typeof result === 'object' && typeof result.stopReason === 'string'
          ? result.stopReason
          : null
      }

      finish(record, record.cancelReason === null ? endedOutcome(record) : settledOutcome(record))
    } catch (error) {
      if (record.settled) return
      if (record.cancelReason !== null) {
        finish(record, settledOutcome(record))
        return
      }
      finish(record, failedOutcome(record, error))
    }
  }

  // --- public surface ------------------------------------------------------

  /**
   * Start one run. Returns immediately with the id the host will poll; the turn itself
   * continues in the background and always settles through `done` (which resolves,
   * never rejects, so the panel can render a status instead of catching).
   *
   * @param {{prompt:string|Array<object>, cwd?:string, timeoutMs?:number,
   *          signal?:AbortSignal, parentSessionId?:string}} [request]
   * @returns {{runId:string, done:Promise<{runId:string, status:string,
   *            stopReason:string|null, failure:object|null}>}}
   */
  function start(request = {}) {
    if (disposed) {
      throw new Error('runner is disposed. Fix: create a new runner with createRunner({ store }) to start another run.')
    }
    const prompt = promptText(request.prompt)
    if (prompt === '') {
      throw new Error('start() needs a non-empty prompt. Fix: pass { prompt: "what agy should do" } (a string or ACP text content blocks).')
    }

    const workspace = path.resolve(
      typeof request.cwd === 'string' && request.cwd !== '' ? request.cwd : cwdDefault,
    )
    const timeoutMs = trivially(request.timeoutMs, defaultTimeoutMs, 1)

    const created = store.create({
      model,
      workspace,
      parentSessionId: request.parentSessionId,
    })
    const runId = created?.runId
    if (typeof runId !== 'string' || runId === '') {
      throw new Error('the run store refused to create a run. Fix: check that the store was not disposed.')
    }

    const record = {
      runId,
      workspace,
      prompt,
      timeoutMs,
      child: null,
      pid: null,
      childExited: false,
      exitInfo: null,
      sessionId: null,
      phase: 'spawn',
      stopReason: null,
      cancelReason: null,
      ladderStarted: false,
      settled: false,
      stderr: '',
      nextRequestId: 1,
      pending: new Map(),
      timers: new Set(),
      normalizer: createNormalizer({
        chunkWindowMs,
        onFlush: (events) => appendAll(runId, events),
      }),
      unsubscribe: null,
      detachSignal: null,
      result: makeDeferred(),
    }

    active.set(runId, record)

    // Registered before anything asynchronous: a cancel arriving one tick later (or a
    // route calling store.cancel) must still find the handler.
    record.unsubscribe = store.onCancel(runId, () => requestCancel(record))

    const signal = request.signal
    if (signal !== null && typeof signal === 'object' && typeof signal.addEventListener === 'function') {
      const onAbort = () => {
        store.cancel(runId)
      }
      if (signal.aborted) {
        store.cancel(runId)
      } else {
        signal.addEventListener('abort', onAbort, { once: true })
        record.detachSignal = () => signal.removeEventListener('abort', onAbort)
      }
    }

    void runTurn(record)

    return { runId, done: record.result.promise }
  }

  /**
   * Ask one run to stop. Delegates to the store so the route, an abort signal and the
   * run timeout all converge on the same idempotent cancellation.
   *
   * @returns {{ok:boolean, accepted:boolean}} `accepted` is false when the run was
   *          already cancelling or already finished.
   */
  function cancel(runId) {
    const result = store.cancel(runId)
    return { ok: result.ok === true, accepted: result.accepted === true }
  }

  /**
   * Stop everything and make sure no agy child survives. The kill is synchronous, so
   * the process tree is already gone when this returns; the promise resolves once the
   * children have been observed exiting (safe to await for a clean teardown).
   */
  function dispose() {
    if (disposed) return Promise.resolve()
    disposed = true

    const waits = []
    for (const record of [...active.values()]) {
      if (record.cancelReason === null) record.cancelReason = 'dispose'
      if (record.child !== null && !record.childExited) terminateTree(record.child)
      closeStdin(record.child)
      finish(record, settledOutcome(record))
      waits.push(record.result.promise)
    }
    active.clear()
    return Promise.all(waits).then(
      () => undefined,
      () => undefined,
    )
  }

  function activeCount() {
    return active.size
  }

  return { start, cancel, dispose, activeCount }
}

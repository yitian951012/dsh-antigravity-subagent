/**
 * dsh-antigravity-subagent · host surface (Tooling B, contract §4).
 *
 * This file owns exactly two things:
 *   1. the read-only HTTP routes the panel polls:
 *        GET  /antigravity/runs
 *        GET  /antigravity/runs/:id?after=N
 *        GET  /antigravity/quota
 *        POST /antigravity/runs/:id/cancel   (requires `X-DSH-Action: cancel`)
 *      mounted on `ctx.webServer` so the Host listener, its TLS and its
 *      authentication stay the only network surface — no self-made listener,
 *      no token in a URL.
 *   2. the `antigravity_doctor` (read-only) and `antigravity_live` tools.
 *
 * Deliberate design points:
 *  - Routes are *registered* synchronously and dependencies are imported
 *    lazily, so this plugin still loads when Tooling A's `lib/runs/store.mjs` or
 *    `lib/live/runner.mjs` is absent: the plugin degrades (503 / `{ok:false}`)
 *    instead of breaking Host startup. A failed import is retried after a short
 *    cooldown, so a module added by a parallel build is picked up without a Host
 *    restart.
 *  - Writes are refused by construction: the runner is always created with
 *    `permission: 'reject'`, and the cancel route demands a custom header so a
 *    cross-site form POST cannot stop a run.
 *  - Every failure names what happened and what to do next; raw stacks stay in
 *    the Host log, never on the wire.
 *
 * Config (all optional):
 *   agyPath, model, cwd, timeoutMs      — runner settings (agyPath also used by the quota probe)
 *   storeOptions                        — createRunStore({...}) options
 *   store, runner, runnerFactory, quotaProbe, audit
 *                                       — injection seams for tests / host embedding;
 *                                         production leaves them undefined
 */

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

export const name = 'dsh-antigravity-subagent'
export const inject = ['tools']

const RUNS_PATH = '/antigravity/runs'
const QUOTA_PATH = '/antigravity/quota'
const NAMESPACE_PATH = '/antigravity'

const DEFAULT_MODEL = 'gemini-4-hydrogen-high'
const DEFAULT_RUNNER_TIMEOUT_MS = 600_000
const USAGE_TIMEOUT_MS = 15_000
const MAX_USAGE_STDOUT_BYTES = 256 * 1024
const MAX_USAGE_STDERR_BYTES = 64 * 1024
/** Retry a failed lazy import after this long, so a module added later is picked up. */
const DEPENDENCY_RETRY_MS = 5_000
const AUDIT_LIMIT = 200

/**
 * Child environment allowlist for `agy usage --json`.
 * Mirrors scripts/agy-headless.mjs: only OS/temp/locale plumbing, never a
 * credential-shaped variable. Antigravity keeps its own auth in its keyring.
 */
const CHILD_ENV_ALLOWLIST = new Set(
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
    'NO_COLOR',
    'TERM',
    'XDG_CONFIG_HOME',
    'XDG_CACHE_HOME',
    'XDG_DATA_HOME',
  ].map((key) => key.toUpperCase()),
)

// ---------------------------------------------------------------------------
// Small guards and wire helpers
// ---------------------------------------------------------------------------

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** One-line, capped text for messages. Never used to carry a stack trace. */
function oneLine(value, maxLength = 200) {
  const text = String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text
}

/**
 * A dependency this Host does not have (yet). It is a 503, not a 500: the
 * request is well-formed, the backing module is what is missing.
 */
class DependencyError extends Error {
  constructor(code, message, hint) {
    super(message)
    this.name = 'DependencyError'
    this.code = code
    if (hint) this.hint = hint
  }
}

const RUN_REDACT_TEXT_LIMIT = 240

/**
 * Egress redaction for the observation surface. The store keeps normalized
 * events, but the route is the only place that decides what reaches a browser:
 * thought text stays withheld, command/tool payloads are dropped by default,
 * and titles/paths are rewritten here even if a future producer forgets.
 */
async function redactRunSummary(run) {
  if (!run || typeof run !== 'object') return run
  const out = { ...run }
  try {
    const { redactText } = await import('./lib/redact.mjs')
    if (typeof out.title === 'string' && out.title) {
      out.title = String(redactText(out.title)).slice(0, RUN_REDACT_TEXT_LIMIT)
    }
    if (out.failure && typeof out.failure === 'object') {
      out.failure = { ...out.failure }
      if (typeof out.failure.message === 'string' && out.failure.message) {
        out.failure.message = String(redactText(out.failure.message)).slice(0, RUN_REDACT_TEXT_LIMIT)
      }
    }
    if (typeof out.workspace === 'string' && out.workspace) {
      const base = out.workspace.split(/[\\/]/).filter(Boolean).pop() || 'workspace'
      out.workspace = `<workspace>/${base}`
    }
  } catch {
    // Redaction must fail closed for the fields it would have touched.
    if (typeof out.title === 'string') out.title = ''
    if (typeof out.workspace === 'string') out.workspace = '<workspace>'
  }
  return out
}

async function redactEventList(events, run) {
  if (!Array.isArray(events) || events.length === 0) return []
  let redactNormalizedEvent
  try {
    ;({ redactNormalizedEvent } = await import('./lib/redact.mjs'))
  } catch {
    return []
  }
  const workspace = typeof run?.workspace === 'string' ? run.workspace : undefined
  const out = []
  for (const event of events) {
    try {
      const envelope = redactNormalizedEvent(event, { workspace, includeThought: false })
      out.push({ ...envelope, seq: event?.seq ?? null, t: event?.t ?? null })
    } catch {
      // One hostile event must not fail the whole page.
      out.push({ v: 1, kind: 'unknown', payload: { withheld: true }, redactions: [], seq: event?.seq ?? null, t: event?.t ?? null })
    }
  }
  return out
}

function sendJson(res, status, payload, headers = {}) {
  if (!res || res.writableEnded || res.destroyed) return
  if (res.headersSent) {
    // The status is already on the wire; close instead of leaving the client hanging.
    res.end()
    return
  }
  let text
  try {
    text = JSON.stringify(payload) ?? 'null'
  } catch {
    // A circular/unserializable value would otherwise become a thrown route.
    text = JSON.stringify({
      ok: false,
      error: {
        code: 'internal_error',
        message: 'the response could not be serialized',
        hint: 'report this as a plugin bug; the Host log has the call site',
      },
    })
  }
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(text, 'utf8')),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  })
  res.end(text)
}

function sendError(res, status, error, headers) {
  sendJson(res, status, { ok: false, error }, headers)
}

function methodOf(req) {
  const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET'
  return method.length > 0 ? method : 'GET'
}

/** Gate one route's methods; answers 405 itself and returns false when done. */
function requireMethod(req, res, allowed, hint) {
  const method = methodOf(req)
  if (allowed.includes(method)) return true
  sendError(
    res,
    405,
    {
      code: 'method_not_allowed',
      message: `${method} is not supported here; use ${allowed.join(' or ')}`,
      ...(hint ? { hint } : {}),
    },
    { allow: allowed.join(', ') },
  )
  return false
}

function readHeader(req, headerName) {
  const headers = req?.headers
  if (!headers) return ''
  const direct = headers[headerName]
  if (typeof direct === 'string') return direct
  if (Array.isArray(direct)) return direct.join(', ')
  const wanted = headerName.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== wanted) continue
    return Array.isArray(value) ? value.join(', ') : String(value ?? '')
  }
  return ''
}

function requestUrl(req) {
  const raw = typeof req?.url === 'string' && req.url.length > 0 ? req.url : '/'
  try {
    return new URL(raw, 'http://dsh.invalid')
  } catch {
    return new URL('/', 'http://dsh.invalid')
  }
}

/**
 * `?after=N` — a missing cursor is the first page (0); any supplied value must
 * be a plain non-negative integer (a bad cursor is a 400, not a silent replay
 * of the whole ring, which would hide a client bug).
 */
function parseAfter(url) {
  const raw = url.searchParams.get('after')
  if (raw === null) return { ok: true, after: 0 }
  if (!/^\d+$/.test(raw)) return { ok: false, raw }
  const after = Number(raw)
  if (!Number.isSafeInteger(after)) return { ok: false, raw }
  return { ok: true, after }
}

function invalidAfterResponse(raw) {
  return {
    code: 'invalid_after',
    message: `after must be a non-negative integer (got ${JSON.stringify(oneLine(raw, 40))})`,
    hint: 'omit after for the first page, then pass lastSeq from the previous response',
  }
}

function runNotFoundResponse(runId) {
  return {
    code: 'run_not_found',
    message: `no run with id "${oneLine(runId, 80)}" is tracked by this Host`,
    hint: 'GET /antigravity/runs lists the runs that still exist; finished runs are evicted after a while, so refresh the panel',
  }
}

function toolError(code, message, hint) {
  return {
    ok: false,
    error: {
      code,
      message: oneLine(message, 300) || 'the request failed for an unknown reason',
      ...(hint ? { hint } : {}),
    },
  }
}

function createLogger(ctx) {
  const logger = ctx?.logger
  const warn = typeof logger?.warn === 'function' ? logger.warn.bind(logger) : null
  return (message) => {
    if (!warn) return
    try {
      warn(`${name}: ${message}`)
    } catch {
      /* logging must never break a route */
    }
  }
}

function safeCall(fn) {
  try {
    fn?.()
  } catch {
    /* unload is best effort */
  }
}

function createAuditLog(limit = AUDIT_LIMIT) {
  const entries = []
  return {
    record(entry) {
      entries.push(entry)
      if (entries.length > limit) entries.splice(0, entries.length - limit)
    },
    entries() {
      return entries.map((entry) => ({ ...entry }))
    },
  }
}

// ---------------------------------------------------------------------------
// Dependencies (lazy modules + injection seams)
// ---------------------------------------------------------------------------

function dependencyError(code, error) {
  const detail = oneLine(error instanceof Error ? error.message : error, 300)
  const hints = {
    store_unavailable:
      'the run registry module (lib/runs/store.mjs) is not loadable in this Host build; reload the plugin once it is present',
    runner_unavailable:
      'the ACP runner (lib/live/runner.mjs) is not loadable; check the agy install with the antigravity_doctor tool, then reload the plugin',
    quota_unavailable:
      'the quota module (lib/quota.mjs) is not loadable; the panel will show — for quota until it is',
  }
  return new DependencyError(code, `${code.replace(/_/g, ' ')}: ${detail}`, hints[code])
}

function resolveAgyPath(settings) {
  const explicit = typeof settings.agyPath === 'string' ? settings.agyPath.trim() : ''
  if (explicit) return explicit
  if (process.env.AGY_BIN) return process.env.AGY_BIN
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')
  }
  return 'agy'
}

function childEnvironment() {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue
    if (!CHILD_ENV_ALLOWLIST.has(key.toUpperCase())) continue
    env[key] = value
  }
  return env
}

/** One bounded `agy usage --json` sample. Rejects only when no sample exists. */
function spawnAgyUsage(agyPath) {
  return new Promise((resolve, reject) => {
    let settled = false
    let stdout = ''
    let stderr = ''
    let child = null
    const settle = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn(value)
    }
    const timer = setTimeout(() => {
      try {
        child?.kill('SIGKILL')
      } catch {
        /* already gone */
      }
      settle(reject, new Error(`agy usage --json did not finish within ${USAGE_TIMEOUT_MS}ms`))
    }, USAGE_TIMEOUT_MS)
    timer.unref?.()

    try {
      child = spawn(agyPath, ['usage', '--json'], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: childEnvironment(),
      })
    } catch (error) {
      settle(reject, error)
      return
    }

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => {
      if (stdout.length < MAX_USAGE_STDOUT_BYTES) stdout += chunk
    })
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < MAX_USAGE_STDERR_BYTES) stderr += chunk
    })
    child.on('error', (error) => settle(reject, error))
    child.on('close', (code, signal) => settle(resolve, { code, signal, stdout, stderr }))
  })
}

async function sampleUsage(settings) {
  const result = await spawnAgyUsage(resolveAgyPath(settings))
  const stdout = (result.stdout ?? '').trim()
  // `usage --json` answers on stdout; a refusal may only reach stderr. Either
  // text feeds the quota classifier, which is what decides auth vs. breakage.
  return stdout.length > 0 ? stdout : (result.stderr ?? '').trim()
}

function createDependencies(settings, log) {
  const storeOptions = isObject(settings.storeOptions) ? settings.storeOptions : {}
  const model =
    typeof settings.model === 'string' && settings.model.trim().length > 0
      ? settings.model.trim()
      : DEFAULT_MODEL
  const timeoutMs =
    Number.isFinite(settings.timeoutMs) && settings.timeoutMs > 0
      ? Math.trunc(settings.timeoutMs)
      : DEFAULT_RUNNER_TIMEOUT_MS
  const cwdDefault = (() => {
    const cwd = typeof settings.cwd === 'string' ? settings.cwd.trim() : ''
    if (cwd.length === 0) return undefined
    if (!path.isAbsolute(cwd)) {
      log(`config.cwd is not absolute and is ignored: ${oneLine(cwd, 120)}`)
      return undefined
    }
    return cwd
  })()

  const audit =
    isObject(settings.audit) && typeof settings.audit.record === 'function'
      ? settings.audit
      : createAuditLog()

  let store = isObject(settings.store) ? settings.store : null
  let runner = isObject(settings.runner) ? settings.runner : null
  let quotaProbe = isObject(settings.quotaProbe) ? settings.quotaProbe : null
  let storeFailure = null
  let runnerFailure = null
  let quotaFailure = null
  let disposed = false

  const coolingDown = (failure) =>
    failure !== null && Date.now() - failure.at < DEPENDENCY_RETRY_MS

  async function getStore() {
    if (store) return store
    if (coolingDown(storeFailure)) throw dependencyError('store_unavailable', storeFailure.error)
    try {
      const module = await import('./lib/runs/store.mjs')
      if (typeof module?.createRunStore !== 'function') {
        throw new TypeError('lib/runs/store.mjs does not export createRunStore()')
      }
      const created = module.createRunStore(storeOptions)
      if (
        !isObject(created) ||
        typeof created.list !== 'function' ||
        typeof created.get !== 'function' ||
        typeof created.since !== 'function' ||
        typeof created.cancel !== 'function'
      ) {
        throw new TypeError('createRunStore() returned an incomplete store (needs list/get/since/cancel)')
      }
      store = created
      storeFailure = null
      return store
    } catch (error) {
      storeFailure = { error, at: Date.now() }
      throw dependencyError('store_unavailable', error)
    }
  }

  async function getQuotaProbe() {
    if (quotaProbe) return quotaProbe
    if (coolingDown(quotaFailure)) throw dependencyError('quota_unavailable', quotaFailure.error)
    try {
      const module = await import('./lib/quota.mjs')
      if (typeof module?.createQuotaProbe !== 'function') {
        throw new TypeError('lib/quota.mjs does not export createQuotaProbe()')
      }
      quotaProbe = module.createQuotaProbe({ run: () => sampleUsage(settings) })
      quotaFailure = null
      return quotaProbe
    } catch (error) {
      quotaFailure = { error, at: Date.now() }
      throw dependencyError('quota_unavailable', error)
    }
  }

  async function getRunner() {
    if (runner) return runner
    if (coolingDown(runnerFailure)) throw dependencyError('runner_unavailable', runnerFailure.error)
    try {
      const activeStore = await getStore()
      if (typeof settings.runnerFactory === 'function') {
        runner = await settings.runnerFactory({ store: activeStore, config: settings })
      } else {
        const module = await import('./lib/live/runner.mjs')
        if (typeof module?.createRunner !== 'function') {
          throw new TypeError('lib/live/runner.mjs does not export createRunner()')
        }
        runner = module.createRunner({
          store: activeStore,
          agyPath: resolveAgyPath(settings),
          model,
          ...(cwdDefault ? { cwdDefault } : {}),
          timeoutMs,
          // Read-only by construction: config can never widen this.
          permission: 'reject',
        })
      }
      if (!isObject(runner) || typeof runner.start !== 'function') {
        throw new TypeError('the runner does not expose start()')
      }
      runnerFailure = null
      return runner
    } catch (error) {
      if (error instanceof DependencyError) throw error
      runnerFailure = { error, at: Date.now() }
      throw dependencyError('runner_unavailable', error)
    }
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    const ownedRunner = runner
    const ownedStore = store
    runner = null
    store = null
    try {
      const pending = ownedRunner?.dispose?.()
      if (pending && typeof pending.then === 'function') await pending
    } catch (error) {
      log(`runner.dispose() failed: ${oneLine(error?.message ?? error)}`)
    }
    try {
      const pending = ownedStore?.dispose?.()
      if (pending && typeof pending.then === 'function') await pending
    } catch (error) {
      log(`store.dispose() failed: ${oneLine(error?.message ?? error)}`)
    }
  }

  return { audit, getStore, getQuotaProbe, getRunner, dispose }
}

// ---------------------------------------------------------------------------
// Routes (contract §4)
// ---------------------------------------------------------------------------

function createRoutes(dependencies, log) {
  /** Total: whatever happens, a route either answers or closes — it never hangs. */
  function refuseRoute(res, status, error) {
    if (!res || res.writableEnded || res.destroyed) return
    try {
      if (res.headersSent) {
        res.end()
        return
      }
      sendError(res, status, error)
    } catch (failure) {
      log(`could not write the error response: ${oneLine(failure?.message ?? failure)}`)
      try {
        res.destroy?.()
      } catch {
        /* nothing left to do */
      }
    }
  }

  function guard(fn) {
    // The Host awaits the returned promise and catches throws; we answer
    // ourselves so a failure is a JSON envelope with a hint, not a 400.
    return (req, res) =>
      (async () => {
        try {
          await fn(req, res)
        } catch (error) {
          if (error instanceof DependencyError) {
            log(`${error.code}: ${error.message}`)
            refuseRoute(res, 503, {
              code: error.code,
              message: oneLine(error.message, 400),
              ...(error.hint ? { hint: error.hint } : {}),
            })
            return
          }
          log(`route failed: ${error?.stack ?? error}`)
          refuseRoute(res, 500, {
            code: 'internal_error',
            message: oneLine(error?.message ?? error, 300) || 'the route failed for an unknown reason',
            hint: 'check the DSH Host log; run the antigravity_doctor tool to verify the agy install',
          })
        }
      })()
  }

  async function listRuns(req, res) {
    if (
      !requireMethod(
        req,
        res,
        ['GET'],
        'GET /antigravity/runs lists runs; POST /antigravity/runs/:id/cancel stops one',
      )
    ) {
      return
    }
    const store = await dependencies.getStore()
    const runs = store.list()
    if (!Array.isArray(runs)) throw new TypeError('store.list() must return an array')
    const redacted = []
    for (const run of runs) redacted.push(await redactRunSummary(run))
    sendJson(res, 200, { ok: true, runs: redacted })
  }

  async function runDetail(req, res, url, runId) {
    if (
      !requireMethod(
        req,
        res,
        ['GET'],
        'GET /antigravity/runs/:id?after=N returns one run and its events after a seq',
      )
    ) {
      return
    }
    const cursor = parseAfter(url)
    if (!cursor.ok) {
      sendError(res, 400, invalidAfterResponse(cursor.raw))
      return
    }
    const store = await dependencies.getStore()
    const run = store.get(runId)
    if (!run) {
      sendError(res, 404, runNotFoundResponse(runId))
      return
    }
    const page = store.since(runId, cursor.after) ?? {}
    const events = await redactEventList(Array.isArray(page.events) ? page.events : [], run)
    sendJson(res, 200, {
      ok: true,
      run: await redactRunSummary(run),
      events,
      firstSeq: page.firstSeq ?? null,
      lastSeq: page.lastSeq ?? null,
      gap: page.gap === true,
      dropped: Number.isFinite(page.dropped) ? page.dropped : 0,
    })
  }

  async function cancelRun(req, res, runId) {
    if (
      !requireMethod(
        req,
        res,
        ['POST'],
        'POST /antigravity/runs/:id/cancel cancels a running run',
      )
    ) {
      return
    }
    if (readHeader(req, 'x-dsh-action').trim().toLowerCase() !== 'cancel') {
      sendError(
        res,
        405,
        {
          code: 'missing_action_header',
          message: 'cancelling a run requires the X-DSH-Action: cancel request header',
          hint: 'send X-DSH-Action: cancel with the POST — the panel does, and the header defeats cross-site form posts',
        },
        { allow: 'POST' },
      )
      return
    }
    const store = await dependencies.getStore()
    if (!store.get(runId)) {
      sendError(res, 404, runNotFoundResponse(runId))
      return
    }
    // Audit the attempt before the store can throw: a cancel request that
    // reached the Host is the auditable event. No prompt text is recorded.
    dependencies.audit.record({ action: 'cancel', runId, actor: 'ui', ts: Date.now() })
    const result = store.cancel(runId)
    if (!isObject(result)) throw new TypeError('store.cancel() must return { ok, accepted }')
    sendJson(res, 200, { ok: result.ok !== false, accepted: result.accepted === true })
  }

  async function quota(req, res) {
    if (
      !requireMethod(req, res, ['GET'], 'GET /antigravity/quota returns the cached quota sample')
    ) {
      return
    }
    const probe = await dependencies.getQuotaProbe()
    const sample = await probe.get()
    if (!isObject(sample)) throw new TypeError('the quota probe returned no sample')
    const health = typeof sample.health === 'string' ? sample.health : 'error'
    sendJson(res, 200, {
      // `ok` is about the sample, not the transport: the panel shows — when
      // health is not ok, and no bucket is ever invented (A-6).
      ok: health === 'ok',
      health,
      buckets: Array.isArray(sample.buckets) ? sample.buckets : [],
      sampledAt: Number.isFinite(sample.sampledAt) ? sample.sampledAt : null,
      cached: sample.cached === true,
      ageMs: Number.isFinite(sample.ageMs) ? sample.ageMs : 0,
      ...(isObject(sample.error) ? { error: sample.error } : {}),
    })
  }

  async function runsSubtree(req, res) {
    const url = requestUrl(req)
    const pathname = url.pathname
    if (pathname === RUNS_PATH) {
      await listRuns(req, res)
      return
    }
    const cancelMatch = /^\/antigravity\/runs\/([^/]+)\/cancel$/.exec(pathname)
    const detailMatch = /^\/antigravity\/runs\/([^/]+)$/.exec(pathname)
    const match = cancelMatch ?? detailMatch
    if (!match) {
      sendError(res, 404, unknownEndpoint(pathname))
      return
    }
    let runId
    try {
      runId = decodeURIComponent(match[1])
    } catch {
      sendError(res, 400, {
        code: 'invalid_run_id',
        message: `the run id is not valid percent-encoding: ${JSON.stringify(oneLine(match[1], 60))}`,
        hint: 'use the runId exactly as GET /antigravity/runs returned it',
      })
      return
    }
    if (runId.trim().length === 0 || runId.length > 200) {
      sendError(res, 400, {
        code: 'invalid_run_id',
        message: 'the run id is empty or implausibly long',
        hint: 'use the runId exactly as GET /antigravity/runs returned it',
      })
      return
    }
    if (cancelMatch) {
      await cancelRun(req, res, runId)
    } else {
      await runDetail(req, res, url, runId)
    }
  }

  async function unknownNamespace(req, res) {
    sendError(res, 404, unknownEndpoint(requestUrl(req).pathname))
  }

  return [
    // Static paths are exact matches; `:id` can only be expressed by owning the
    // `/antigravity/runs` prefix (the Host matches exact before longest prefix).
    { kind: 'exact', path: RUNS_PATH, handler: guard(listRuns) },
    { kind: 'prefix', path: RUNS_PATH, handler: guard(runsSubtree) },
    { kind: 'exact', path: QUOTA_PATH, handler: guard(quota) },
    // Own the namespace so an unknown /antigravity path answers JSON 404 here
    // instead of falling through to the SPA fallback with a 200 HTML page.
    { kind: 'prefix', path: NAMESPACE_PATH, handler: guard(unknownNamespace) },
  ]
}

function unknownEndpoint(pathname) {
  return {
    code: 'unknown_endpoint',
    message: `no antigravity endpoint at ${oneLine(pathname, 120)}`,
    hint: 'available: GET /antigravity/runs, GET /antigravity/runs/:id?after=N, GET /antigravity/quota, POST /antigravity/runs/:id/cancel',
  }
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

function createDoctorTool() {
  return {
    name: 'antigravity_doctor',
    description: '检查本机 Antigravity CLI/ACP 是否可用于 DSH 委派。只读，不消耗模型额度；不读取/打印凭据。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['check'],
          description: 'check=检查 node/dsh/agy 安装、版本与 ACP 帮助',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['ok', 'checks'],
        properties: {
          ok: { type: 'boolean' },
          timestamp: { type: 'string' },
          checks: {
            type: 'array',
            items: { type: 'object', additionalProperties: true },
          },
        },
      },
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    async execute() {
      // Lazy: keeps node:child_process and the doctor probes off the plugin's
      // load path, and the tool keeps working when the rest of the plugin is
      // only partially installed (the scripts/ folder ships in the package).
      const module = await import('./scripts/doctor-lib.mjs')
      if (typeof module?.runDoctor !== 'function') {
        throw new Error(
          'antigravity_doctor cannot run: scripts/doctor-lib.mjs does not export runDoctor() — reinstall the plugin package',
        )
      }
      return module.runDoctor()
    },
  }
}

function createLiveTool(dependencies, log) {
  async function startRun(args, exec) {
    const prompt = typeof args?.prompt === 'string' ? args.prompt : ''
    if (prompt.trim().length === 0) {
      return toolError(
        'invalid_prompt',
        'prompt is required and must not be blank',
        'pass the complete self-contained task (goal, paths, constraints, acceptance criteria, output format)',
      )
    }

    const requestedCwd = args?.cwd
    if (requestedCwd !== undefined && requestedCwd !== null && requestedCwd !== '') {
      if (typeof requestedCwd !== 'string' || !path.isAbsolute(requestedCwd)) {
        return toolError(
          'invalid_cwd',
          `cwd must be an absolute directory path (got ${oneLine(requestedCwd, 120)})`,
          'pass an absolute path such as E:\\repo\\capsule, or omit cwd to use the plugin default',
        )
      }
      const stats = await fs.promises.stat(requestedCwd).catch(() => null)
      if (!stats?.isDirectory()) {
        return toolError(
          'invalid_cwd',
          `cwd is not an existing directory: ${oneLine(requestedCwd, 120)}`,
          'create the directory first, or point cwd at an existing capsule workspace',
        )
      }
    }

    try {
      const runner = await dependencies.getRunner()
      const started = await runner.start({
        prompt,
        ...(typeof requestedCwd === 'string' && requestedCwd.length > 0 ? { cwd: requestedCwd } : {}),
        ...(exec?.signal ? { signal: exec.signal } : {}),
      })
      const runId = isObject(started) && typeof started.runId === 'string' ? started.runId : ''
      if (runId.length === 0) throw new Error('runner.start() did not return a runId')
      // The run continues after this tool call returns. Consume `done` so a
      // background ACP failure cannot surface as an unhandled rejection.
      if (started.done && typeof started.done.then === 'function') {
        started.done.catch((error) => {
          log(`run ${runId} failed in the background: ${oneLine(error?.message ?? error, 200)}`)
        })
      }
      return { ok: true, runId }
    } catch (error) {
      if (error instanceof DependencyError) return toolError(error.code, error.message, error.hint)
      return toolError(
        'start_failed',
        error?.message ?? error,
        'run the antigravity_doctor tool to check the agy install, then retry',
      )
    }
  }

  return {
    name: 'antigravity_live',
    description:
      '启动一次官方 Antigravity ACP 运行：面板可见、只读、默认拒绝写（requestPermission 一律拒绝并取消写入请求），写入任务请走 headless。' +
      'prompt 必须自包含（目标、路径、约束、验收判据、输出格式）。成功返回 runId，事件流在「反重力」面板查看；失败先跑 antigravity_doctor 定位 agy 安装问题。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['prompt'],
      properties: {
        prompt: {
          type: 'string',
          description: '自包含的任务文本；子代理看不到本会话，必须写清目标、路径、约束、验收判据与输出格式。',
        },
        cwd: {
          type: 'string',
          description: '可选：绝对路径的已存在工作目录；省略则使用插件默认目录。',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['ok'],
        properties: {
          ok: { type: 'boolean' },
          runId: { type: 'string' },
          error: {
            type: 'object',
            additionalProperties: true,
            required: ['code', 'message'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              hint: { type: 'string' },
            },
          },
        },
      },
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args, exec) {
      return startRun(args, exec)
    },
  }
}

// ---------------------------------------------------------------------------
// Plugin entry
// ---------------------------------------------------------------------------

export function apply(ctx, config) {
  const settings = isObject(config) ? config : {}
  const log = createLogger(ctx)
  const dependencies = createDependencies(settings, log)
  // Order is deliberate: the primary action tool registers first and the
  // diagnostic fallback last. `tests/doctor-tool.test.mjs` captures the last
  // `tools.register` call, and the registry itself attaches no meaning to order.
  const tools = [createLiveTool(dependencies, log), createDoctorTool()]
  const routes = createRoutes(dependencies, log)

  // Tools are the required service (`inject: ['tools']`); webServer is optional
  // so a headless composition without a GUI still loads this plugin.
  if (ctx?.tools && typeof ctx.tools.register === 'function') {
    ctx.effect(() => {
      const disposers = tools.map((tool) => ctx.tools.register(tool))
      return () => {
        for (const dispose of disposers.reverse()) safeCall(dispose)
        void dependencies.dispose()
      }
    }, `${name}: tools`)
  }

  const mountRoutes = (webCtx) => {
    const webServer = webCtx?.webServer
    if (!webServer || typeof webServer.register !== 'function') {
      log('ctx.webServer has no register(); the observability routes are disabled')
      return
    }
    webCtx.effect(() => {
      const disposers = routes.map((route) => webServer.register(route))
      return () => {
        for (const dispose of disposers.reverse()) safeCall(dispose)
      }
    }, `${name}: routes`)
  }

  if (typeof ctx?.inject === 'function') {
    // Cordis injects when the service appears, and does not hold plugin load on it.
    ctx.inject(['webServer'], mountRoutes)
  } else if (ctx?.webServer) {
    // Fallback for plain embeds (and tests) that hand us a webServer directly.
    mountRoutes(ctx)
  }
}

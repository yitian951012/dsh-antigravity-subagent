/**
 * Provider test harness: resolves and loads the *real, pinned* ACP provider package,
 * supplies the two seam modules it needs that are not installed as peers here, and runs
 * it against a fake ACP child process over real stdio JSON-RPC.
 *
 * Why a seam double: `@deepseek-ai/dsh-subagent-acp` declares `@deepseek-ai/dsh-subagent`
 * and `@deepseek-ai/dsh-timeout` as peer dependencies. In a DSH install those live inside
 * the app runtime; in this workspace only the provider itself is on disk. Tests must not
 * fake the provider (that would test the test), so only the four seam helpers used across
 * the provider boundary are doubled (tests/fixtures/peer/) and resolution prefers a real
 * package whenever one resolves. The fake child is a separate process, exactly like `agy`.
 *
 * Artifacts per run: `<artifactDir>/pid-<n>/{wire.ndjson,spawn.json,result.json,ready}`.
 * Set CONTRACTS_ARTIFACT_DIR to keep them in a stable place; otherwise they live under
 * the OS temp dir and each test reports the path via `t.diagnostic`.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'

const FIXTURES_DIR = import.meta.dirname
const PACKAGE_ROOT = path.resolve(FIXTURES_DIR, '..', '..')
const FAKE_AGY = path.join(FIXTURES_DIR, 'fake-agy.mjs')
const PEER_DIR = path.join(FIXTURES_DIR, 'peer')

const RUN_STAMP = new Date().toISOString().replace(/[:.]/g, '-')
let artifactRootCache
let benchSequence = 0

export function artifactRoot() {
  if (artifactRootCache !== undefined) return artifactRootCache
  artifactRootCache = process.env.CONTRACTS_ARTIFACT_DIR
    ? path.resolve(process.env.CONTRACTS_ARTIFACT_DIR)
    : path.join(os.tmpdir(), 'dsh-antigravity-subagent-contracts', RUN_STAMP)
  fs.mkdirSync(artifactRootCache, { recursive: true })
  return artifactRootCache
}

function looksLikeProviderDir(dir) {
  return typeof dir === 'string' && dir.length > 0 && fs.existsSync(path.join(dir, 'lib', 'index.js'))
}

function pinnedProviderVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'))
    return pkg?.dependencies?.['@deepseek-ai/dsh-subagent-acp'] ?? null
  } catch {
    return null
  }
}

function providerVersionAt(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version ?? null
  } catch {
    return null
  }
}

/** Resolve the provider package: explicit env, plugin-local node_modules, then DSH profiles. */
function resolveProviderDir() {
  const candidates = []
  if (process.env.DSH_ACP_PROVIDER_DIR) candidates.push(path.resolve(process.env.DSH_ACP_PROVIDER_DIR))
  candidates.push(path.join(PACKAGE_ROOT, 'node_modules', '@deepseek-ai', 'dsh-subagent-acp'))
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  for (const homeDir of new Set([dshHome, path.join(os.homedir(), '.dsh')])) {
    const profilesDir = path.join(homeDir, 'profiles')
    if (!fs.existsSync(profilesDir)) continue
    for (const profile of fs.readdirSync(profilesDir).sort()) {
      candidates.push(path.join(profilesDir, profile, 'node_modules', '@deepseek-ai', 'dsh-subagent-acp'))
    }
    candidates.push(path.join(homeDir, 'node_modules', '@deepseek-ai', 'dsh-subagent-acp'))
  }
  const usable = candidates.filter(looksLikeProviderDir)
  const pin = pinnedProviderVersion()
  // Prefer the build that matches the plugin's exact pin; profiles may lag a
  // release behind (alphabetical scan would otherwise pick a stale one).
  const found = (pin ? usable.find((dir) => providerVersionAt(dir) === pin) : undefined)
    ?? usable[0]
  if (found === undefined) {
    throw new Error(
      'contract tests need the real pinned ACP provider package; set DSH_ACP_PROVIDER_DIR '
      + `or install @deepseek-ai/dsh-subagent-acp@${pin ?? '<pinned version>'} into dsh-antigravity-subagent/node_modules. `
      + `Probed: ${candidates.join(' | ')}`,
    )
  }
  return found
}

export const PROVIDER_PACKAGE_DIR = resolveProviderDir()

const shimMap = new Map([
  ['@deepseek-ai/dsh-subagent', pathToFileURL(path.join(PEER_DIR, 'dsh-subagent.mjs')).href],
  ['@deepseek-ai/dsh-timeout', pathToFileURL(path.join(PEER_DIR, 'dsh-timeout.mjs')).href],
])
let hooksInstalled = false

/** Map peer imports to the seam doubles only when normal resolution truly fails. */
function installPeerShims() {
  if (hooksInstalled) return
  hooksInstalled = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const shimUrl = shimMap.get(specifier)
      if (shimUrl === undefined) return nextResolve(specifier, context)
      try {
        return nextResolve(specifier, context)
      } catch (error) {
        if (error?.code === 'ERR_MODULE_NOT_FOUND' || error?.code === 'MODULE_NOT_FOUND') {
          return { url: shimUrl, shortCircuit: true }
        }
        throw error
      }
    },
  })
}

let providerPromise
async function loadProvider() {
  if (providerPromise === undefined) {
    installPeerShims()
    providerPromise = import(pathToFileURL(path.join(PROVIDER_PACKAGE_DIR, 'lib', 'index.js')).href)
  }
  return providerPromise
}

/** Fixed diagnostic line, mirroring the provider's own failureDiagnostic fields. */
export function failureLine({ stage, category, stopReason, exitCode }) {
  const fields = ['provider: ACP', `stage: ${stage}`, `category: ${category}`]
  if (stopReason !== undefined) fields.push(`stop reason: ${stopReason}`)
  if (exitCode !== null && exitCode !== undefined) fields.push(`exit code: ${exitCode}`)
  return `Subagent failure (${fields.join('; ')})`
}

/** A path that is guaranteed not to exist, for the spawn-failure scenario. */
export function missingExecutable(label = 'missing-agy') {
  return path.join(artifactRoot(), 'missing-bin', `${label}-${RUN_STAMP}.exe`)
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function logLine(wirePath, entry) {
  fs.appendFileSync(wirePath, `${JSON.stringify({ ts: Date.now(), ...entry })}\n`)
}

function stringEnv(source) {
  const out = {}
  for (const [key, value] of Object.entries(source ?? {})) {
    if (value === undefined || value === null) continue
    out[key] = String(value)
  }
  return out
}

function waitForPath(target, timeoutMs = 10_000) {
  // Condition wait (existence), not a fixed sleep: the child writes the marker once its
  // prompt turn has started. Polling avoids fs.watch handle/watcher lifetime quirks on
  // Windows while still resolving the moment the condition becomes true.
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const poll = () => {
      if (fs.existsSync(target)) {
        resolve()
        return
      }
      if (Date.now() - startedAt >= timeoutMs) {
        reject(new Error(`timed out after ${timeoutMs}ms waiting for ${path.basename(target)}`))
        return
      }
      setTimeout(poll, 10)
    }
    poll()
  })
}

/** Wait for a spawned fake child to exit; boolean, never throws on timeout. */
export function waitForChildExit(target, timeoutMs = 5_000) {
  const info = target?.done !== undefined ? target : target?.child
  if (info === undefined || info?.done === undefined) return Promise.resolve(true)
  if (info.exited) return Promise.resolve(true)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs)
    info.done.then(
      () => {
        clearTimeout(timer)
        resolve(true)
      },
      () => {
        clearTimeout(timer)
        resolve(false)
      },
    )
  })
}

/** Read the child's wire log (JSONL). Missing log => empty list (e.g. spawn failure). */
export function readWireLog(target) {
  const wirePath = typeof target === 'string' ? target : target?.wireLogPath
  if (!wirePath || !fs.existsSync(wirePath)) return []
  return fs
    .readFileSync(wirePath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return { dir: 'raw', raw: line }
      }
    })
}

export function wireEvents(target) {
  return readWireLog(target).filter((entry) => entry.dir === 'event')
}

export function wireRequests(target) {
  return readWireLog(target).filter(
    (entry) => entry.dir === 'in' && entry.msg !== undefined && typeof entry.msg.method === 'string',
  )
}

/** Assistant text out of a provider result's ContentBlock[] (non-text blocks contribute ''). */
export function resultText(result) {
  return (result?.output ?? [])
    .map((block) => (block?.type === 'text' && typeof block.text === 'string' ? block.text : ''))
    .join('')
}

function spawnFakeChild(spec, state) {
  const argv = Array.isArray(spec.argv) ? spec.argv.map(String) : []
  const record = {
    argv: [...argv],
    cwd: spec.cwd,
    stdio: spec.stdio,
    graceMs: spec.graceMs,
    envKeys: Object.keys(spec.env ?? {}).sort(),
    at: Date.now(),
  }
  state.spawnCalls.push(record)

  const [command, ...args] = argv
  if (command === undefined || !fs.existsSync(command)) {
    // The provider catches a synchronous spawn failure as stage/process-start; the seam
    // contract is "spawn throws if the executable cannot be started".
    const error = new Error(`spawn ${command ?? '<empty>'} ENOENT`)
    error.code = 'ENOENT'
    record.error = error.message
    throw error
  }

  const child = spawn(command, args, {
    cwd: spec.cwd,
    env: { ...process.env, ...stringEnv(spec.env) },
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  })

  const pid = child.pid
  const runDir = path.join(state.artifactDir, `pid-${pid}`)
  fs.mkdirSync(runDir, { recursive: true })
  const wireLogPath = path.join(runDir, 'wire.ndjson')
  record.pid = pid
  record.dir = runDir
  record.wireLogPath = wireLogPath
  writeJson(path.join(runDir, 'spawn.json'), {
    argv: record.argv,
    cwd: record.cwd,
    pid,
    graceMs: record.graceMs,
    envKeys: record.envKeys,
  })

  // Pipe errors (write-after-end, child gone) must not crash the test process; the
  // provider observes process exit through `done` instead.
  child.stdin?.on('error', () => {})
  child.stdout?.on('error', () => {})
  child.on('error', (error) => {
    record.spawnError = error.message
    logLine(wireLogPath, { dir: 'event', kind: 'spawn-error', message: error.message })
  })

  const info = {
    pid,
    proc: child,
    // The seam contract exposes piped protocol streams as stream properties; the provider
    // rejects a handle without both (run.ts "dropped a piped protocol stream").
    stdin: child.stdin,
    stdout: child.stdout,
    record,
    dir: runDir,
    wireLogPath,
    exited: false,
    outcome: undefined,
    terminate() {
      if (info.exited) return
      try {
        child.kill('SIGKILL')
      } catch {
        // already gone
      }
    },
    waitForExit(signal) {
      if (info.exited) return Promise.resolve(true)
      if (signal === undefined) return info.done.then(() => true)
      if (signal.aborted) return Promise.resolve(false)
      return new Promise((resolve) => {
        const onAbort = () => {
          signal.removeEventListener('abort', onAbort)
          resolve(false)
        }
        signal.addEventListener('abort', onAbort, { once: true })
        info.done.then(
          () => {
            signal.removeEventListener('abort', onAbort)
            resolve(true)
          },
          () => {
            signal.removeEventListener('abort', onAbort)
            resolve(true)
          },
        )
      })
    },
  }

  info.done = new Promise((resolve) => {
    child.once('exit', (code, signal) => {
      info.exited = true
      info.outcome = { exitCode: code, signal: signal ?? null }
      record.exitCode = code
      record.signal = signal ?? null
      writeJson(path.join(runDir, 'exit.json'), info.outcome)
      resolve(info.outcome)
    })
  })
  // Keep the promise observed even if the provider never awaits it.
  info.done.catch(() => {})
  state.children.set(pid, info)
  return info
}

/**
 * Build a bench: one real provider instance (`apply(ctx, config)`) wired to a fake
 * subprocess seam. Runs are started through `provider.start()`; a bench can host
 * several concurrent runs (the concurrency contract test needs that).
 */
export async function createBench(options = {}) {
  const {
    label = 'contract',
    scenario = 'success',
    stopReason,
    permission = 'reject',
    command = process.execPath,
    argsExtra = [],
    env = {},
    disposeEofGraceMs = 1_000,
    disposeGraceMs = 800,
  } = options

  const providerModule = await loadProvider()
  const artifactDir = path.join(artifactRoot(), `${label}-${++benchSequence}`)
  fs.mkdirSync(artifactDir, { recursive: true })

  const spawnCalls = []
  const warnings = []
  const children = new Map()
  let registeredProvider
  let closed = false

  const childEnv = stringEnv({
    FAKE_ACP_LOG_DIR: artifactDir,
    FAKE_ACP_SCENARIO: scenario,
    ...(stopReason === undefined ? {} : { FAKE_ACP_STOP_REASON: stopReason }),
    ...env,
  })

  const ctx = {
    logger: {
      warn(...args) {
        warnings.push(args.map((part) => (typeof part === 'string' ? part : String(part))).join(' '))
      },
    },
    subagents: {
      registerProvider(provider) {
        registeredProvider = provider
      },
    },
    subprocess: {
      spawn(spec) {
        return spawnFakeChild(spec, { spawnCalls, children, artifactDir })
      },
    },
  }

  providerModule.apply(ctx, {
    providerName: 'antigravity',
    command,
    args: [FAKE_AGY, '--model', 'gemini-4-hydrogen-high', 'acp', '--sandbox', '--disable-telemetry', ...argsExtra],
    permission,
    env: childEnv,
    disposeEofGraceMs,
    disposeGraceMs,
  })

  if (registeredProvider === undefined) throw new Error('provider did not register itself on ctx.subagents')

  const bench = {
    artifactDir,
    warnings,
    spawnCalls,
    provider: registeredProvider,

    workspace(name) {
      const dir = path.join(artifactDir, 'ws', ...String(name).split('/'))
      fs.mkdirSync(dir, { recursive: true })
      return dir
    },

    childFor(spawnRecord) {
      return spawnRecord?.pid === undefined ? undefined : children.get(spawnRecord.pid)
    },

    async waitForSpawnExit(spawnRecord, timeoutMs = 5_000) {
      return waitForChildExit(bench.childFor(spawnRecord), timeoutMs)
    },

    async start({ cwd, prompt }) {
      const before = spawnCalls.length
      const controller = new AbortController()
      const request = { signal: controller.signal, cwd, prompt: [{ type: 'text', text: prompt }] }
      let handle
      try {
        handle = await registeredProvider.start(request)
      } catch (error) {
        const spawnRecord = spawnCalls[before]
        writeJson(path.join(artifactDir, 'startup-failure.json'), {
          message: error?.message,
          name: error?.name,
          cause: error?.cause?.message,
          spawn: spawnRecord,
        })
        if (spawnRecord?.pid !== undefined) await bench.waitForSpawnExit(spawnRecord, 5_000)
        throw error
      }
      const spawnRecord = spawnCalls[before]
      const info = bench.childFor(spawnRecord)
      writeJson(path.join(info.dir, 'request.json'), { cwd, prompt })
      return makeRun({ bench, handle, controller, spawnRecord, info })
    },

    async startFailing({ cwd, prompt }) {
      const before = spawnCalls.length
      try {
        const run = await bench.start({ cwd, prompt })
        await run.dispose()
        throw new Error('expected provider.start() to fail, but it published a run')
      } catch (error) {
        const spawnRecord = spawnCalls[before]
        const info = bench.childFor(spawnRecord)
        writeJson(path.join(artifactDir, 'startup-failure.json'), {
          message: error?.message,
          name: error?.name,
          cause: error?.cause?.message,
          spawn: spawnRecord,
        })
        if (info !== undefined) await bench.waitForSpawnExit(spawnRecord, 5_000)
        return { error, spawn: spawnRecord ?? undefined }
      }
    },

    async closeAll() {
      if (closed) return
      closed = true
      const live = [...children.values()].filter((info) => !info.exited)
      for (const info of live) info.terminate()
      await Promise.all(live.map((info) => waitForChildExit(info, 5_000)))
    },
  }

  return bench
}

function makeRun({ bench, handle, controller, spawnRecord, info }) {
  let disposed
  const run = {
    handle,
    controller,
    spawn: spawnRecord,
    child: info,
    bench,
    get dir() {
      return info?.dir
    },
    get wireLogPath() {
      return info?.wireLogPath
    },

    abort() {
      controller.abort()
    },

    async observe() {
      try {
        const result = await handle.result
        writeJson(path.join(info.dir, 'result.json'), { kind: 'result', result })
        return result
      } catch (error) {
        writeJson(path.join(info.dir, 'result.json'), {
          kind: 'error',
          name: error?.name,
          message: error?.message,
          stack: error?.stack,
        })
        throw error
      }
    },

    async waitForReady(timeoutMs = 10_000) {
      await waitForPath(path.join(info.dir, 'ready'), timeoutMs)
    },

    async dispose() {
      if (disposed !== undefined) return disposed
      disposed = (async () => {
        if (info?.exited) return
        try {
          await handle.dispose?.()
        } catch (error) {
          writeJson(path.join(info.dir, 'teardown-error.json'), {
            name: error?.name,
            message: error?.message,
            stack: error?.stack,
          })
          info?.terminate()
          throw error
        } finally {
          if (info !== undefined && !info.exited) {
            const exited = await waitForChildExit(info, 3_000)
            if (!exited) {
              info.terminate()
              await waitForChildExit(info, 5_000)
            }
          }
        }
      })()
      return disposed
    },
  }
  return run
}

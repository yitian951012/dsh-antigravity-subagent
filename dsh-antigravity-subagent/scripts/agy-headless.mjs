#!/usr/bin/env node
/**
 * dsh-antigravity-subagent · Phase 1 P1-E headless fallback adapter.
 *
 * Runs the official Antigravity CLI in print/stream-json mode and returns one
 * evidence envelope. This script is a deliberate fallback/evidence channel, not
 * a replacement for the read-only ACP `subagent_antigravity` tool.
 *
 * Safety invariants:
 * - `spawn()` only; `shell: false`. No command string interpolation.
 * - The task is sent on stdin as a stream-json `user` event; it never appears in
 *   the child's argv.
 * - The child environment is allowlisted. Credentials are never read, printed,
 *   or forwarded; authentication stays in Antigravity's own keyring.
 * - `--workspace` must be an absolute, existing directory and becomes the child cwd.
 * - Exit 0 is not success by itself: a SUCCESS result plus a soft-deny notice is
 *   reported as `blocked`.
 *
 * Exit codes: 0 succeeded_candidate, 1 failed, 2 rejected, 3 timeout,
 *             4 blocked/soft-deny, 130 cancelled.
 */
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { spawn, spawnSync } from 'node:child_process'

const STATUS_EXIT = {
  succeeded_candidate: 0,
  failed: 1,
  rejected: 2,
  timeout: 3,
  blocked: 4,
  cancelled: 130
}

const DEFAULT_TIMEOUT_MS = 300_000
const MAX_TIMEOUT_MS = 3_600_000
const MIN_TIMEOUT_MS = 100
const WATCHDOG_GRACE_MS = 1_000
const MAX_STDERR_BYTES = 64 * 1024

const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])
// agy has no `--mode default` value. Omission means "use agy's own setting"
// (since 1.5.7 this is Auto where available, Default elsewhere).
const MODES = new Set(['accept-edits', 'auto', 'plan'])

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
    'TERM',
    'COLORTERM',
    'NO_COLOR',
    'FORCE_COLOR',
    'XDG_CONFIG_HOME',
    'XDG_CACHE_HOME',
    'XDG_DATA_HOME',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS'
  ].map((key) => key.toUpperCase())
)

const HELP = [
  'agy-headless · run official Antigravity CLI headless, return one JSON envelope',
  '',
  'Usage:',
  '  node scripts/agy-headless.mjs --task <text> --workspace <absolute-dir> [options]',
  '',
  'Required:',
  '  --task <text>          Self-contained prompt. It is sent to agy on stdin as a',
  '                         stream-json user event and is never placed in argv.',
  '  --workspace <dir>      Absolute existing directory; becomes agy child cwd.',
  '                         The directory is not a security boundary by itself.',
  '',
  'Options:',
  '  --model <slug>         Model slug from `agy models` (default: agy settings).',
  '  --effort <level>       low | medium | high | xhigh | max (default: agy settings).',
  '  --timeout <duration>   Default 300s, max 3600s. Accepts 200ms, 30s, 5m, 1h.',
  '  --schema <json|file>   JSON Schema passed to agy --json-schema; inline JSON or',
  '                         an existing .json file path. Output is checked against it.',
  '  --conversation <id>    Resume an existing agy conversation (same workspace).',
  '  --mode <mode>          accept-edits | auto | plan. Omit to use agy\'s own',
  '                         setting (since 1.5.7 often auto, not a read-only guarantee).',
  '                         There is no `default` value; set agentMode in agy settings to pin it.',
  '  --no-sandbox           Disable agy terminal sandbox (not recommended).',
  '  --json                 Print exactly one JSON envelope on stdout; no colors/ANSI.',
  '  -h, --help             Show this help.',
  '',
  'Output envelope:',
  '  {ok,status,conversationId,output,structured,usage,denied,softDenied,exitCode,diagnostic}',
  '  status: succeeded_candidate | failed | rejected | timeout | blocked | cancelled',
  '',
  'Exit codes:',
  '  0  succeeded_candidate (evidence only; run your own post-assertions)',
  '  1  failed (spawn/protocol/non-zero/unknown result, empty or invalid output)',
  '  2  rejected (bad CLI arguments, relative/missing workspace, bad schema)',
  '  3  timeout (watchdog fired or agy reported DEADLINE_EXCEEDED)',
  '  4  blocked (authentication/quota/permission denied or soft-deny)',
  '  130 cancelled (SIGINT/SIGTERM)',
  '',
  'Notes:',
  '  - soft-deny means agy exited 0 but a tool needed approval; it is never success.',
  '  - usage is agy cumulative conversation usage, not per-turn wall-clock duration.',
  '  - envelope exitCode is agy child exit code; the wrapper exit code is the status mapping above.',
  '  - This adapter does not read credentials and passes a minimal child env.',
  '  - It does not prove the task is done; verify files/diffs/commands separately.',
  '',
  'Examples:',
  '  node scripts/agy-headless.mjs --task "Review README, return JSON {ok:boolean}" \\',
  '    --workspace "E:\\work\\capsule" --json --schema \'{"type":"object","required":["ok"]}\'',
  '  node scripts/agy-headless.mjs --task "Reply exactly: OK" \\',
  '    --workspace "E:\\work\\capsule" --conversation <id> --model gemini-4-hydrogen-high --json',
  '',
  'Prompt transport: stdin (stream-json user event). No shell. No task text in argv.'
].join('\n')

class UsageError extends Error {
  constructor(message, fix) {
    super(message)
    this.name = 'UsageError'
    this.fix = fix
  }
}

function baseResult() {
  return {
    ok: false,
    status: 'failed',
    conversationId: null,
    output: '',
    structured: null,
    usage: null,
    denied: false,
    softDenied: false,
    exitCode: null,
    diagnostic: null
  }
}

function rejectedResult(error) {
  const result = baseResult()
  result.status = 'rejected'
  const message = error instanceof Error ? error.message : 'invalid arguments'
  const fix = error && typeof error.fix === 'string' ? error.fix : 'run --help for usage'
  result.diagnostic = `${message}. Fix: ${fix}`
  return result
}

function failedResult(diagnostic, extra = {}) {
  const result = baseResult()
  result.status = 'failed'
  result.diagnostic = diagnostic
  Object.assign(result, extra)
  return result
}

function parseDuration(raw) {
  const text = String(raw).trim().toLowerCase()
  let ms
  if (/^\d+(?:\.\d+)?ms$/.test(text)) {
    ms = Number.parseFloat(text)
  } else if (/^\d+(?:\.\d+)?s$/.test(text)) {
    ms = Number.parseFloat(text) * 1000
  } else if (/^\d+(?:\.\d+)?m$/.test(text)) {
    ms = Number.parseFloat(text) * 60_000
  } else if (/^\d+(?:\.\d+)?h$/.test(text)) {
    ms = Number.parseFloat(text) * 3_600_000
  } else if (/^\d+(?:\.\d+)?$/.test(text)) {
    ms = Number.parseFloat(text) * 1000
  } else {
    throw new UsageError(
      `invalid --timeout value '${raw}'`,
      'use a duration like 30s, 5m, 1h, or 200ms (min 100ms, max 3600s)'
    )
  }
  if (!Number.isFinite(ms) || ms < MIN_TIMEOUT_MS) {
    throw new UsageError(
      `--timeout is below the ${MIN_TIMEOUT_MS}ms minimum`,
      'use at least 100ms'
    )
  }
  if (ms > MAX_TIMEOUT_MS) {
    throw new UsageError(
      '--timeout exceeds the 3600s maximum',
      'split the task or raise the limit only after a human decision'
    )
  }
  return Math.round(ms)
}

function parseArgs(argv) {
  if (argv.length === 0) return { help: true }

  const options = {
    json: false,
    sandbox: true,
    task: null,
    workspace: null,
    model: null,
    effort: null,
    timeout: String(DEFAULT_TIMEOUT_MS / 1000) + 's',
    schema: null,
    conversation: null,
    mode: null
  }

  for (let index = 0; index < argv.length; index += 1) {
    let flag = argv[index]
    if (flag === '--help' || flag === '-h') return { help: true }
    if (flag === '--json') {
      options.json = true
      continue
    }
    if (flag === '--no-sandbox') {
      options.sandbox = false
      continue
    }
    if (flag === '--sandbox') {
      options.sandbox = true
      continue
    }

    let value
    if (flag.startsWith('--') && flag.includes('=')) {
      const splitAt = flag.indexOf('=')
      value = flag.slice(splitAt + 1)
      flag = flag.slice(0, splitAt)
    }

    const takeValue = () => {
      if (value !== undefined) return value
      const next = argv[index + 1]
      if (next === undefined) {
        throw new UsageError(`missing value for ${flag}`, `pass a value after ${flag}`)
      }
      index += 1
      return next
    }

    switch (flag) {
      case '--task':
        options.task = takeValue()
        break
      case '--workspace':
        options.workspace = takeValue()
        break
      case '--model':
        options.model = takeValue()
        break
      case '--effort':
        options.effort = takeValue()
        break
      case '--timeout':
        options.timeout = takeValue()
        break
      case '--schema':
        options.schema = takeValue()
        break
      case '--conversation':
        options.conversation = takeValue()
        break
      case '--mode':
        options.mode = takeValue()
        break
      default:
        throw new UsageError(
          `unknown option '${flag}'`,
          'run --help and use only documented flags'
        )
    }
  }

  return { options }
}

function loadSchema(raw) {
  if (raw === null || raw === undefined) return null
  const trimmed = String(raw).trim()
  if (trimmed === '') {
    throw new UsageError('--schema is empty', 'pass an inline JSON schema object or a .json file path')
  }

  let text = trimmed
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    const schemaPath = path.resolve(trimmed)
    if (!fs.existsSync(schemaPath)) {
      throw new UsageError(
        'schema file does not exist',
        'pass an inline schema object or an existing .json file path'
      )
    }
    text = fs.readFileSync(schemaPath, 'utf8').trim()
  }

  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new UsageError(
      '--schema is not valid JSON',
      'pass an inline JSON object (quoted) or the path to a valid .json schema file'
    )
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new UsageError(
      '--schema must be a JSON object',
      'pass a JSON Schema object, not a scalar or array'
    )
  }
  return { text, json: parsed }
}

function validateOptions(options) {
  if (typeof options.task !== 'string' || options.task.trim() === '') {
    throw new UsageError('--task is required', 'pass a self-contained prompt with --task')
  }
  if (typeof options.workspace !== 'string' || options.workspace === '') {
    throw new UsageError('--workspace is required', 'pass an absolute existing directory')
  }
  if (!path.isAbsolute(options.workspace)) {
    throw new UsageError(
      '--workspace must be an absolute path',
      'pass --workspace with an absolute directory (for example E:\\work\\capsule)'
    )
  }

  let stat
  try {
    stat = fs.statSync(options.workspace)
  } catch {
    throw new UsageError(
      'workspace does not exist',
      'create the directory or pass an existing absolute path'
    )
  }
  if (!stat.isDirectory()) {
    throw new UsageError(
      'workspace is not a directory',
      'pass an existing directory, not a file'
    )
  }

  try {
    options.workspace = fs.realpathSync(options.workspace)
  } catch {
    throw new UsageError(
      'workspace could not be resolved',
      'check permissions and pass a readable absolute directory'
    )
  }

  if (options.effort !== null && !EFFORTS.has(String(options.effort).toLowerCase())) {
    throw new UsageError(
      `invalid --effort '${options.effort}'`,
      'use low, medium, high, xhigh, or max'
    )
  }
  options.effort = options.effort === null ? null : String(options.effort).toLowerCase()

  if (options.mode !== null && options.mode !== undefined) {
    const mode = String(options.mode)
    if (mode === 'default') {
      throw new UsageError(
        "agy has no --mode 'default' value",
        'omit --mode to use agy\'s own setting (since 1.5.7 often auto), or pass accept-edits, auto, or plan; to pin Default, set agentMode in agy settings'
      )
    }
    if (!MODES.has(mode)) {
      throw new UsageError(
        `invalid --mode '${mode}'`,
        'use accept-edits, auto, or plan, or omit --mode to use agy\'s own setting'
      )
    }
  } else {
    options.mode = null
  }

  if (options.conversation !== null) {
    options.conversation = String(options.conversation).trim()
    if (options.conversation === '') {
      throw new UsageError('--conversation is empty', 'pass an existing conversation id')
    }
  }

  options.timeoutMs = parseDuration(options.timeout)
  const schema = loadSchema(options.schema)
  options.schemaJson = schema?.json ?? null
  options.schemaText = schema?.text ?? null
  return options
}

function isNodeScript(candidate) {
  return /\.(?:mjs|cjs|js)$/i.test(candidate)
}

function looksLikePath(candidate) {
  return (
    path.isAbsolute(candidate) ||
    candidate.startsWith('.') ||
    candidate.includes('\\') ||
    candidate.includes('/')
  )
}

function resolveAgy() {
  const explicit = process.env.AGY_BIN
  if (explicit) {
    const resolved = looksLikePath(explicit) ? path.resolve(explicit) : explicit
    if (isNodeScript(resolved)) {
      if (!fs.existsSync(resolved)) {
        return {
          error:
            'agy was not found (AGY_NOT_FOUND). Fix: set AGY_BIN to the absolute path of agy.exe, or install Antigravity CLI so %LOCALAPPDATA%\\agy\\bin\\agy.exe exists.'
        }
      }
      // Test seam: a .mjs fake agy runs through the current Node binary. The
      // production path below still spawns the native agy executable directly.
      return { command: process.execPath, preArgs: [resolved], source: 'AGY_BIN' }
    }
    if (looksLikePath(resolved) && !fs.existsSync(resolved)) {
      return {
        error:
          'agy was not found (AGY_NOT_FOUND). Fix: set AGY_BIN to the absolute path of agy.exe, or install Antigravity CLI so %LOCALAPPDATA%\\agy\\bin\\agy.exe exists.'
      }
    }
    return { command: resolved, preArgs: [], source: 'AGY_BIN' }
  }

  if (process.env.LOCALAPPDATA) {
    const local = path.join(
      process.env.LOCALAPPDATA,
      'agy',
      'bin',
      process.platform === 'win32' ? 'agy.exe' : 'agy'
    )
    if (fs.existsSync(local)) {
      return { command: local, preArgs: [], source: 'LOCALAPPDATA' }
    }
  }

  return { command: 'agy', preArgs: [], source: 'PATH' }
}

function buildChildEnv() {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && CHILD_ENV_ALLOWLIST.has(key.toUpperCase())) {
      env[key] = value
    }
  }
  return env
}

function buildAgyArgs(options) {
  const args = ['--input-format', 'stream-json', '--output-format', 'stream-json']
  if (options.model) args.push('--model', options.model)
  if (options.effort) args.push('--effort', options.effort)
  if (options.schemaText) args.push('--json-schema', options.schemaText)
  if (options.conversation) args.push('--conversation', options.conversation)
  if (options.sandbox) args.push('--sandbox')
  // --mode is only passed when explicitly requested: agy has no `default`
  // enum, and omission respects the user's agy agentMode setting.
  if (options.mode) args.push('--mode', options.mode)
  args.push('--disable-slash-commands')
  // agy owns the first timeout; the outer watchdog is only a safety net.
  args.push('--print-timeout', `${Math.ceil(options.timeoutMs / 1000)}s`)
  return args
}

function terminateTree(child) {
  if (!child || child.pid === null || child.pid === undefined) return
  if (process.platform === 'win32') {
    let killed = false
    try {
      const result = spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        stdio: 'ignore',
        windowsHide: true
      })
      killed = !result.error && result.status === 0
    } catch {
      killed = false
    }
    if (!killed) {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }
    return
  }

  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    try {
      child.kill('SIGKILL')
    } catch {
      /* already gone */
    }
  }
}

function textMatches(text, pattern) {
  return typeof text === 'string' && pattern.test(text)
}

function softDenyDetected(text) {
  return textMatches(text, /soft[- ]denied|soft[- ]deny/i) ||
    textMatches(text, /approval (?:required|needed) (?:in|for) headless/i) ||
    textMatches(text, /could not obtain approval/i) ||
    textMatches(text, /permission request (?:was )?denied/i) ||
    textMatches(text, /requires (?:approval|permission) (?:in|and) headless/i)
}

function authDetected(text) {
  return textMatches(text, /not authenticated|unauthenticated|sign[ -]?in|login required/i) ||
    textMatches(text, /auth(?:entication)? (?:failed|required|timed out)|-32000/i) ||
    textMatches(text, /waiting for authentication|please sign in/i) ||
    textMatches(text, /missing credentials|credentials? (?:not found|missing)/i)
}

function quotaDetected(text) {
  return textMatches(text, /quota|rate limit|429|resource_exhausted|out of credits|billing/i)
}

function permissionDetected(text) {
  return textMatches(text, /permission denied|forbidden|access denied|not permitted/i) ||
    textMatches(text, /denied by (?:policy|permission|settings)/i)
}

function timeoutDetected(text, finishedReason) {
  if (typeof finishedReason === 'string' && /print_timeout/i.test(finishedReason)) return true
  return textMatches(text, /deadline_exceeded|print timeout|timed out|timeout/i)
}

function matchesType(value, type) {
  switch (type) {
    case 'object':
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    case 'array':
      return Array.isArray(value)
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'string':
      return typeof value === 'string'
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    default:
      return true
  }
}

function jsonEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

/**
 * Small JSON Schema subset used to reject clear contract violations without a
 * dependency. agy enforces the schema upstream; this is a second, local check.
 */
function validateSchema(value, schema, at = '$') {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) return null

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.some((type) => matchesType(value, type))) {
      return `${at}: expected ${types.join('|')}`
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((entry) => jsonEqual(entry, value))) {
    return `${at}: value is not in the allowed enum`
  }
  if (Object.prototype.hasOwnProperty.call(schema, 'const') && !jsonEqual(schema.const, value)) {
    return `${at}: value does not match const`
  }

  if (Array.isArray(schema.allOf)) {
    for (const subSchema of schema.allOf) {
      const error = validateSchema(value, subSchema, at)
      if (error) return error
    }
  }
  if (Array.isArray(schema.anyOf)) {
    const ok = schema.anyOf.some((subSchema) => validateSchema(value, subSchema, at) === null)
    if (!ok) return `${at}: value does not match anyOf`
  }
  if (Array.isArray(schema.oneOf)) {
    const matches = schema.oneOf.filter((subSchema) => validateSchema(value, subSchema, at) === null)
    if (matches.length !== 1) return `${at}: value must match exactly one oneOf branch`
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) {
          return `${at}: missing required property '${key}'`
        }
      }
    }
    if (schema.properties && typeof schema.properties === 'object') {
      for (const [key, subSchema] of Object.entries(schema.properties)) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
          const error = validateSchema(value[key], subSchema, `${at}.${key}`)
          if (error) return error
        }
      }
    }
    if (schema.additionalProperties === false) {
      const declared = schema.properties && typeof schema.properties === 'object'
        ? new Set(Object.keys(schema.properties))
        : new Set()
      for (const key of Object.keys(value)) {
        if (!declared.has(key)) return `${at}: unexpected property '${key}'`
      }
    }
  }

  if (Array.isArray(value) && schema.items && typeof schema.items === 'object') {
    for (let index = 0; index < value.length; index += 1) {
      const error = validateSchema(value[index], schema.items, `${at}[${index}]`)
      if (error) return error
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      return `${at}: string is shorter than minLength`
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      return `${at}: string is longer than maxLength`
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(value)) return `${at}: string does not match pattern`
      } catch {
        /* an invalid pattern is agy's contract problem, not ours */
      }
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) return `${at}: below minimum`
    if (typeof schema.maximum === 'number' && value > schema.maximum) return `${at}: above maximum`
  }

  return null
}

function spawnFailureDiagnostic(error) {
  const code = error && typeof error.code === 'string' ? error.code : ''
  if (code === 'ENOENT') {
    return 'agy was not found (AGY_NOT_FOUND). Fix: set AGY_BIN to the absolute path of agy.exe, or install Antigravity CLI so %LOCALAPPDATA%\\agy\\bin\\agy.exe exists.'
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return 'agy could not be executed (AGY_PERMISSION_DENIED). Fix: check the executable permission and path; this adapter never elevates privileges.'
  }
  if (code === 'EINVAL' && process.platform === 'win32') {
    return 'agy could not be started (EINVAL). Fix: point AGY_BIN at agy.exe, not a .cmd/.bat shim; this adapter spawns without a shell.'
  }
  return `agy could not be started${code ? ` (${code})` : ''}. Fix: verify AGY_BIN points to a runnable agy executable; run --help for usage.`
}

function finalizeResult(options, state, code, signal) {
  const result = baseResult()
  result.exitCode = typeof code === 'number' ? code : null

  const final = state.finalResult
  const response = final && typeof final.response === 'string' ? final.response : null
  result.output = response === null ? state.textParts.join('') : response
  result.conversationId =
    (final && typeof final.conversation_id === 'string' ? final.conversation_id : null) ||
    (state.init && typeof state.init.conversation_id === 'string' ? state.init.conversation_id : null) ||
    state.conversationId ||
    null
  const structuredValue = final && Object.prototype.hasOwnProperty.call(final, 'structured_output')
    ? final.structured_output
    : null
  result.structured = structuredValue === undefined ? null : structuredValue
  result.usage = final && final.usage && typeof final.usage === 'object'
    ? final.usage
    : (state.lastUsage && typeof state.lastUsage === 'object' ? state.lastUsage : null)

  const resultStatus = final && typeof final.status === 'string' ? final.status.toUpperCase() : null
  const errorText = final && typeof final.error === 'string' ? final.error : ''
  const finishedReason = final && typeof final.finished_reason === 'string' ? final.finished_reason : ''
  const stderrSoft = softDenyDetected(state.stderr)
  const soft = state.softFromEvents || stderrSoft || softDenyDetected(errorText)
  const permission = permissionDetected(state.stderr) || permissionDetected(errorText)
  const auth = authDetected(state.stderr) || authDetected(errorText) || permission
  const quota = quotaDetected(errorText) || quotaDetected(state.stderr)
  const timeout =
    state.timedOut ||
    (typeof code === 'number' && code === 3 && resultStatus !== 'SUCCESS') ||
    (resultStatus === 'ERROR' && timeoutDetected(errorText, finishedReason)) ||
    (resultStatus === null && timeoutDetected(state.stderr, finishedReason))

  result.softDenied = soft
  result.denied = soft || auth || quota

  if (state.spawnError) {
    result.status = 'failed'
    result.diagnostic = spawnFailureDiagnostic(state.spawnError)
    return result
  }

  if (state.cancelled) {
    result.status = 'cancelled'
    result.diagnostic = 'agy was cancelled by SIGINT/SIGTERM. Fix: no result is trusted; verify no agy process remains and re-run if needed.'
    return result
  }

  if (timeout) {
    if (auth) {
      result.status = 'blocked'
      result.diagnostic = 'Antigravity reported an authentication/permission failure before producing a result (AGY_NOT_AUTHENTICATED or AGY_PERMISSION_DENIED). Fix: run `agy` interactively and sign in, or adjust agy permissions; this adapter never reads or forwards credentials.'
      return result
    }
    if (soft) {
      result.status = 'blocked'
      result.diagnostic = 'Antigravity soft-denied a tool action and the run timed out before a result (blocked, not success). Fix: add an explicit permissions.allow rule for the tool, or use --mode plan/default for read-only work.'
      return result
    }
    result.status = 'timeout'
    result.diagnostic = `Antigravity run timed out after ${options.timeoutMs}ms (AGY_TIMEOUT). Fix: increase --timeout (max 3600s), split the task, or check quota; verify no agy process remains.`
    return result
  }

  if (state.badJsonLine !== null) {
    result.status = 'failed'
    result.diagnostic = `agy emitted invalid JSON on stdout at line ${state.badJsonLine} (AGY_PROTOCOL_ERROR). Fix: verify agy supports --output-format stream-json and diagnostics stay on stderr; no result was trusted.`
    return result
  }

  if (resultStatus === null && state.protocolError) {
    result.status = 'failed'
    result.diagnostic = 'agy emitted an error event instead of a result event (AGY_PROTOCOL_ERROR). Fix: verify agy --version, inspect stderr without prompts, and do not trust this run.'
    return result
  }

  if (resultStatus === 'ERROR') {
    if (soft) {
      result.status = 'blocked'
      result.diagnostic = 'Antigravity soft-denied a tool action; the turn continued with exit 0 and the result must not be treated as success. Fix: add an explicit permissions.allow rule for the tool, or use --mode plan/default for read-only work.'
    } else if (auth) {
      result.status = 'blocked'
      result.diagnostic = 'Antigravity reported an authentication/permission failure (AGY_NOT_AUTHENTICATED or AGY_PERMISSION_DENIED). Fix: run `agy` interactively and sign in, or adjust agy permissions; this adapter never reads or forwards credentials.'
    } else if (quota) {
      result.status = 'blocked'
      result.diagnostic = 'Antigravity reported quota/rate-limit exhaustion (AGY_QUOTA_EXHAUSTED). Fix: wait for quota reset or reduce scope; check `agy usage` outside this adapter.'
    } else {
      result.status = 'failed'
      result.diagnostic = `agy reported ERROR${finishedReason ? ` (finished_reason=${finishedReason})` : ''} (AGY_PROTOCOL_ERROR). Fix: re-run with --json and inspect agy stderr; do not treat this as success.`
    }
    return result
  }

  if (resultStatus === 'SUCCESS') {
    if (typeof code === 'number' && code !== 0) {
      result.status = 'failed'
      result.diagnostic = `agy exited ${code} even though it reported SUCCESS. Fix: inspect stderr and do not trust this result; verify agy version and the stream-json contract.`
      return result
    }
    if (soft) {
      result.status = 'blocked'
      result.diagnostic = 'Antigravity soft-denied a tool action; agy exited 0 but the run is blocked, not success. Fix: add an explicit permissions.allow rule for the tool, or use --mode plan/default for read-only work.'
      return result
    }
    if (options.schemaJson) {
      if (result.structured === null) {
        result.status = 'failed'
        result.diagnostic = 'agy reported SUCCESS but returned no structured_output despite --json-schema (AGY_PROTOCOL_ERROR). Fix: verify agy supports --json-schema with stream-json; do not trust this run.'
        return result
      }
      const schemaError = validateSchema(result.structured, options.schemaJson)
      if (schemaError) {
        result.status = 'failed'
        result.diagnostic = `structured_output does not match --schema at ${schemaError} (AGY_PROTOCOL_ERROR). Fix: tighten the prompt or schema and do not treat this run as success.`
        return result
      }
    }
    if (result.output.trim() === '' && result.structured === null) {
      result.status = 'failed'
      result.diagnostic = 'agy reported SUCCESS but returned neither response text nor structured_output. Fix: check the prompt and agy version; no result is trusted.'
      return result
    }
    result.status = 'succeeded_candidate'
    result.ok = true
    result.diagnostic = null
    return result
  }

  if (resultStatus !== null) {
    result.status = 'failed'
    result.diagnostic = `agy returned an unknown status '${resultStatus}' (AGY_PROTOCOL_ERROR). Fix: check the agy version and the stream-json result contract.`
    return result
  }

  if (state.softFromEvents || stderrSoft) {
    if (typeof code === 'number' && code === 0) {
      result.status = 'blocked'
      result.diagnostic = 'Antigravity soft-denied a tool action and the stream ended without a result. Fix: add an explicit permissions.allow rule or use plan/default; this run is not success.'
      return result
    }
  }

  if (auth || quota) {
    result.status = 'blocked'
    result.diagnostic = auth
      ? 'Antigravity reported an authentication/permission failure (AGY_NOT_AUTHENTICATED or AGY_PERMISSION_DENIED). Fix: run `agy` interactively and sign in, or adjust agy permissions; this adapter never reads or forwards credentials.'
      : 'Antigravity reported quota/rate-limit exhaustion (AGY_QUOTA_EXHAUSTED). Fix: wait for quota reset or reduce scope; check `agy usage` outside this adapter.'
    return result
  }

  if (typeof code === 'number' && code !== 0) {
    result.status = 'failed'
    result.diagnostic = `agy exited ${code} without a parseable result (AGY_PROTOCOL_ERROR). Fix: verify agy --version and that --output-format stream-json is supported; re-run without --json to inspect stderr.`
    return result
  }

  if (signal) {
    result.status = 'failed'
    result.diagnostic = `agy was terminated by ${signal} before producing a result. Fix: check the process tree and re-run with a larger --timeout if this was unexpected.`
    return result
  }

  result.status = 'failed'
  result.diagnostic = 'agy stream ended without a result event (AGY_PROTOCOL_ERROR). Fix: verify agy supports --output-format stream-json; no result is trusted.'
  return result
}

function runHeadless(options) {
  return new Promise((resolve) => {
    const agy = resolveAgy()
    if (agy.error) {
      resolve(failedResult(agy.error))
      return
    }

    const state = {
      finalResult: null,
      init: null,
      conversationId: null,
      textParts: [],
      lastUsage: null,
      badJsonLine: null,
      protocolError: null,
      stderr: '',
      softFromEvents: false,
      spawnError: null,
      timedOut: false,
      cancelled: false,
      done: false,
      lineNumber: 0
    }

    let child
    try {
      child = spawn(agy.command, [...agy.preArgs, ...buildAgyArgs(options)], {
        cwd: options.workspace,
        env: buildChildEnv(),
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      resolve(failedResult(spawnFailureDiagnostic(error)))
      return
    }

    let watchdog = null
    let killFallback = null

    const finish = (code, signal) => {
      if (state.done) return
      state.done = true
      clearTimeout(watchdog)
      clearTimeout(killFallback)
      process.removeListener('SIGINT', onSignal)
      process.removeListener('SIGTERM', onSignal)
      resolve(finalizeResult(options, state, code, signal))
    }

    const onSignal = () => {
      if (state.cancelled) return
      state.cancelled = true
      terminateTree(child)
      killFallback = setTimeout(() => finish(null, 'SIGTERM'), 3000)
    }

    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)

    watchdog = setTimeout(() => {
      if (state.done) return
      state.timedOut = true
      terminateTree(child)
      killFallback = setTimeout(() => finish(null, 'SIGKILL'), 3000)
    }, options.timeoutMs + WATCHDOG_GRACE_MS)

    child.on('error', (error) => {
      state.spawnError = error
      finish(null, null)
    })

    child.on('close', (code, signal) => {
      finish(code, signal)
    })

    child.stdin.on('error', () => {
      /* the child may exit before reading stdin; close still wins */
    })

    const stdout = readline.createInterface({ input: child.stdout, crlfDelay: Infinity })
    stdout.on('line', (line) => {
      state.lineNumber += 1
      const text = line.replace(/^\uFEFF/, '')
      if (text.trim() === '') return
      let event
      try {
        event = JSON.parse(text)
      } catch {
        if (state.badJsonLine === null) state.badJsonLine = state.lineNumber
        return
      }
      if (event === null || typeof event !== 'object' || Array.isArray(event)) {
        if (state.badJsonLine === null) state.badJsonLine = state.lineNumber
        return
      }

      if (event.event === 'init') {
        state.init = event.init && typeof event.init === 'object' ? event.init : {}
        if (typeof event.conversation_id === 'string') state.conversationId = event.conversation_id
        if (typeof state.init.conversation_id === 'string') state.conversationId = state.init.conversation_id
        return
      }

      if (event.event === 'step_update') {
        const step = event.step_update
        if (!step || typeof step !== 'object') return
        if (typeof step.conversation_id === 'string') state.conversationId = step.conversation_id
        if (typeof step.text_delta === 'string' && (step.step_type === 'agent_response' || !step.step_type)) {
          state.textParts.push(step.text_delta)
        }
        if (step.usage && typeof step.usage === 'object') state.lastUsage = step.usage
        if (
          step.state === 'DENIED' ||
          step.denied === true ||
          step.permission_decision === 'deny' ||
          step.decision === 'deny'
        ) {
          state.softFromEvents = true
        }
        const stepError = typeof step.error === 'string' ? step.error : ''
        if (softDenyDetected(stepError)) state.softFromEvents = true
        return
      }

      if (event.event === 'result') {
        state.finalResult = event.result && typeof event.result === 'object' ? event.result : event
        return
      }

      if (event.event === 'error') {
        state.protocolError = 'error event'
        return
      }

      // A plain `--output-format json` envelope (or a tolerant result) has no
      // event key but still carries status/conversation_id/response.
      if (typeof event.status === 'string') {
        state.finalResult = event
      }
    })

    child.stderr.on('data', (chunk) => {
      if (state.stderr.length >= MAX_STDERR_BYTES) return
      const text = chunk.toString('utf8')
      state.stderr += text.slice(0, MAX_STDERR_BYTES - state.stderr.length)
    })

    try {
      child.stdin.write(
        JSON.stringify({ event: 'user', message: { content: options.task } }) + '\n'
      )
      child.stdin.end()
    } catch (error) {
      state.spawnError = state.spawnError || error
      terminateTree(child)
    }
  })
}

function formatUsage(usage) {
  if (!usage || typeof usage !== 'object') return 'unavailable'
  const total = typeof usage.total_tokens === 'number' ? usage.total_tokens : '?'
  const input = typeof usage.input_tokens === 'number' ? usage.input_tokens : '?'
  const output = typeof usage.output_tokens === 'number' ? usage.output_tokens : '?'
  return `total=${total} input=${input} output=${output}`
}

function printResult(result, asJson) {
  if (asJson) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    if (!result.ok) {
      process.stderr.write(`agy-headless: ${result.status}: ${result.diagnostic}\n`)
    }
    return
  }

  if (result.ok) {
    process.stdout.write(`agy-headless: ${result.status}\n`)
    process.stdout.write(`conversation: ${result.conversationId ?? 'none'}\n`)
    process.stdout.write(`usage: ${formatUsage(result.usage)}\n`)
    if (result.structured !== null) {
      process.stdout.write(`structured: ${JSON.stringify(result.structured)}\n`)
    }
    process.stdout.write('output:\n')
    process.stdout.write(result.output.endsWith('\n') ? result.output : result.output + '\n')
    return
  }

  process.stderr.write(`agy-headless: ${result.status}\n`)
  process.stderr.write(`error: ${result.diagnostic}\n`)
  if (result.output.trim() !== '') {
    process.stderr.write('partial output:\n')
    process.stderr.write(result.output.endsWith('\n') ? result.output : result.output + '\n')
  }
}

async function main() {
  const argv = process.argv.slice(2)
  const wantsJson = argv.includes('--json')

  let parsed
  try {
    parsed = parseArgs(argv)
  } catch (error) {
    const result = rejectedResult(error)
    printResult(result, wantsJson)
    process.exitCode = STATUS_EXIT.rejected
    return
  }

  if (parsed.help) {
    process.stdout.write(HELP + '\n')
    process.exitCode = STATUS_EXIT.succeeded_candidate
    return
  }

  let options
  try {
    options = validateOptions(parsed.options)
  } catch (error) {
    const result = rejectedResult(error)
    printResult(result, parsed.options.json)
    process.exitCode = STATUS_EXIT.rejected
    return
  }

  const result = await runHeadless(options)
  printResult(result, options.json)
  process.exitCode = STATUS_EXIT[result.status] ?? STATUS_EXIT.failed
}

main().catch((error) => {
  const result = failedResult(
    `agy-headless internal error (${error && error.name ? error.name : 'unknown'}). Fix: run --help; if it persists, capture only metadata, never prompts or credentials.`
  )
  printResult(result, process.argv.includes('--json'))
  process.exitCode = STATUS_EXIT.failed
})

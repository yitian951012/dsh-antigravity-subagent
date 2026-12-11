/**
 * Server-side redaction for the Antigravity observation surface.
 *
 * Plan contract: docs/plans/visualization-plan.md §6.1 (O-3) and A-2.
 * This module is the trust boundary between raw ACP `session/update` events and
 * the read-only HTTP routes. Anything that is not explicitly re-built into
 * `payload` below is dropped here — the client never receives it, so the client
 * never has to hide it.
 *
 * Envelope: { v: 1, kind, payload, redactions: [{ field, why, hits }] }
 *   kind    — message | thought | tool | usage | meta | unknown
 *   field   — source field the redaction applies to (dotted, event-relative)
 *   why     — stable reason token (see reasons in this file)
 *   hits    — positive count of removed/replaced items in that field
 *
 * Integration order (chosen): normalize the raw ACP frame first
 * (lib/acp/normalize.mjs, raw payloads dropped by default), then redact the
 * normalized event with `redactNormalizedEvent` — that is the egress boundary.
 * Normalize is not an egress boundary on its own: it forwards `text`/`title`
 * as agy sent them, and the `run_command` title *is* the command line.
 * `redactEvent` remains the frame-level entry for probes/early paths and is
 * never a substitute for the event-level check.
 *
 * Pure by construction: no filesystem, no environment, no child processes, no
 * network, no third-party imports. Only node:crypto, for stable command hashes.
 * Credential values are never read; only the event text passed in is scanned.
 */

import { createHash } from 'node:crypto'

export const ENVELOPE_VERSION = 1
export const MAX_FIELD_BYTES = 4096
export const TRUNCATION_MARKER = '…[truncated]'

const MIN_FIELD_BYTES = 64
const MAX_ARRAY_ITEMS = 16
const MAX_INPUT_KEYS = 24
const PATH_FIELD_BYTES = 1024
const HASH_HEX_LENGTH = 12
// Bound regex work on hostile/oversized input before any field truncation.
const HARD_INPUT_BYTES = 256 * 1024
// Stand-in for a workspace-root fragment whose path continuation landed in
// another event (ACP chunks split absolute paths mid-segment).
const WORKSPACE_PLACEHOLDER = '<workspace>'
const BLOCKED_INPUT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

// ---------------------------------------------------------------------------
// Character classes
// ---------------------------------------------------------------------------

const LINE_SEPARATOR_RE = /[\u2028\u2029]/g
const CRLF_RE = /\r\n?/g
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g
// Covers bidi overrides/isolates (202A-202E, 2066-2069, 061C), zero-width
// joiners/spaces (200B-200F, FEFF), soft hyphen and Mongolian vowel separator.
const BIDI_RE = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD\u180E]/g
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

// ---------------------------------------------------------------------------
// Path shapes (best-effort scrub for free text; structured paths use
// toWorkspacePath directly)
// ---------------------------------------------------------------------------

const FILE_URL_PREFIX_RE = /^file:\/\/\/?/i
const FILE_URL_RE = /file:\/\/\/[^\s"'<>)\]}]+/gi
const DRIVE_PATH_RE = /\b[A-Za-z]:[\\/][^\s"'<>|;,()]*/g
const UNC_PATH_RE = /\\\\[^\s"'<>|;,]+/g
const POSIX_USER_PATH_RE =
  /\/(?:Users|home|root|tmp|var\/folders|private\/var\/folders|mnt\/[a-z]\/Users)\/[^\s"'<>|;,()]*/g
const URL_WITH_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i
const WINDOWS_ABSOLUTE_RE = /^[A-Za-z]:[\\/]/

// ---------------------------------------------------------------------------
// Sensitive value shapes
//
// Baseline: security/threat-model-v0.1.md §3.3 — replace with a typed
// [REDACTED:<type>] marker. Rules run in order; whole blocks before headers,
// specific token shapes before the generic key=value rule.
// ---------------------------------------------------------------------------

const SECRET_RULES = [
  {
    id: 'private_key',
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED:private_key]',
  },
  {
    // Unterminated key block: redact from the header to the end of the field.
    // Fail closed rather than leave base64 key material behind.
    id: 'private_key_open_block',
    re: /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----|$)/g,
    replace: () => '[REDACTED:private_key]',
  },
  {
    id: 'private_key_header',
    re: /-----BEGIN [A-Z0-9 ]{0,32}-----/g,
    replace: () => '[REDACTED:private_key_header]',
  },
  {
    id: 'google_oauth',
    re: /\bya29\.[0-9A-Za-z._-]{10,}/g,
    replace: () => '[REDACTED:google_oauth]',
  },
  {
    id: 'google_oauth_refresh',
    re: /\b1\/\/[0-9A-Za-z._-]{10,}/g,
    replace: () => '[REDACTED:google_oauth]',
  },
  {
    id: 'google_api_key',
    re: /\bAIza[0-9A-Za-z_-]{20,}/g,
    replace: () => '[REDACTED:google_api_key]',
  },
  {
    id: 'openai_key',
    re: /\bsk-[A-Za-z0-9_-]{16,}/g,
    replace: () => '[REDACTED:openai_key]',
  },
  {
    id: 'github_token',
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g,
    replace: () => '[REDACTED:github_token]',
  },
  {
    id: 'slack_token',
    re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g,
    replace: () => '[REDACTED:slack_token]',
  },
  {
    id: 'bearer',
    re: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
    replace: () => '[REDACTED:bearer]',
  },
  {
    id: 'jwt',
    re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    replace: () => '[REDACTED:jwt]',
  },
  {
    id: 'url_userinfo',
    re: /\b(https?:\/\/)[^\s/:@<>]+:[^\s/@<>]+@/gi,
    replace: (_match, scheme) => `${scheme}[REDACTED:userinfo]@`,
  },
  {
    id: 'credential_assignment',
    // `token=`, `password:`, `"client_secret": "..."` ... keeps the key name
    // so diagnostics stay useful; only the value is replaced.
    re: /\b(access_token|refresh_token|id_token|client_secret|client_id|api[_-]?key|apikey|secret|password|passwd|pwd|auth_token|token)\b["']?(\s*[:=]\s*)(?!\[REDACTED)("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[^\s&"'`<>,}\]]{3,})/gi,
    replace: (_match, key) => `${key}=[REDACTED:credential]`,
  },
]

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

const EVENT_KIND = {
  agent_message_chunk: 'message',
  agent_thought_chunk: 'thought',
  tool_call: 'tool',
  tool_call_update: 'tool',
  usage_update: 'usage',
  session_info_update: 'meta',
  current_mode_update: 'meta',
  config_option_update: 'meta',
  available_commands_update: 'meta',
}

const COMMAND_TOOL_NAMES = new Set([
  'run_command',
  'execute_command',
  'run_terminal_cmd',
  'run_shell_command',
  'shell',
  'terminal',
  'bash',
  'pwsh',
  'powershell',
  'exec',
])

const FILE_PATH_KEYS = ['Path', 'path', 'FilePath', 'filePath', 'TargetFile', 'targetFile', 'file_path']
const FILE_CONTENT_KEYS = [
  'Content',
  'content',
  'FileContent',
  'fileContent',
  'Text',
  'text',
  'newText',
  'NewText',
]

function replaceCount(text, re, replacement) {
  let hits = 0
  const out = text.replace(re, (...args) => {
    hits += 1
    return typeof replacement === 'function' ? replacement(...args) : replacement
  })
  return { text: out, hits }
}

function normalizeMaxBytes(value) {
  if (typeof value !== 'number' || !Number.isInteger(value)) return MAX_FIELD_BYTES
  if (value < MIN_FIELD_BYTES || value > 1024 * 1024) return MAX_FIELD_BYTES
  return value
}

function stripUnsafeCharacters(text) {
  const lineSeparators = replaceCount(text, LINE_SEPARATOR_RE, '\n')
  const newlines = replaceCount(lineSeparators.text, CRLF_RE, '\n')
  const controls = replaceCount(newlines.text, CONTROL_RE, '')
  const bidi = replaceCount(controls.text, BIDI_RE, '')
  const surrogates = replaceCount(bidi.text, LONE_SURROGATE_RE, '')
  return {
    text: surrogates.text,
    hits: lineSeparators.hits + newlines.hits + controls.hits + bidi.hits + surrogates.hits,
  }
}

function applySecretRules(text) {
  let hits = 0
  let out = text
  for (const rule of SECRET_RULES) {
    out = out.replace(rule.re, (...args) => {
      hits += 1
      return rule.replace(...args)
    })
  }
  return { text: out, hits }
}

function cutToBytes(text, maxBytes) {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return { text, removed: 0 }
  let used = 0
  let out = ''
  let removed = 0
  for (const char of text) {
    const size = Buffer.byteLength(char, 'utf8')
    if (used + size > maxBytes) {
      removed += 1
      continue
    }
    used += size
    out += char
  }
  return { text: out, removed }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Match a workspace-root *tail* that lost its drive prefix because an ACP
 * chunk split the path (e.g. `docs/...` preceded by only the project folder).
 * Only distinctive tails are used, so ordinary prose is not rewritten.
 */
function workspaceTailPatterns(workspaceRoot) {
  if (typeof workspaceRoot !== 'string') return []
  const root = unifySlashes(workspaceRoot.trim())
  if (!root) return []
  const segments = root.split('/').filter(Boolean).slice(-32)
  const patterns = []

  for (let index = 1; index < segments.length; index += 1) {
    const tail = segments.slice(index)
    if (tail.length === 1) {
      const last = tail[0]
      const distinctive = /[^\x00-\x7F]/.test(last) ? last.length >= 4 : last.length >= 8
      if (!distinctive) continue
    }
    const body = tail.map(escapeRegExp).join('[\\\\/]+')
    // Consume the following separator too, so the remainder is already relative.
    patterns.push({ weight: tail.length, re: new RegExp(`${body}[\\\\/]`, 'gi') })
  }

  return patterns.sort((a, b) => b.weight - a.weight)
}

function truncateToBytes(text, maxBytes) {
  const effective = normalizeMaxBytes(maxBytes)
  if (Buffer.byteLength(text, 'utf8') <= effective) return { text, truncated: false, hits: 0 }

  const budget = Math.max(0, effective - Buffer.byteLength(TRUNCATION_MARKER, 'utf8'))
  let used = 0
  let out = ''
  let removed = 0
  for (const char of text) {
    const size = Buffer.byteLength(char, 'utf8')
    if (used + size > budget) {
      removed += 1
      continue
    }
    used += size
    out += char
  }
  return { text: out + TRUNCATION_MARKER, truncated: true, hits: Math.max(1, removed) }
}

function unifySlashes(value) {
  return value.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '')
}

function basenameOf(value) {
  const parts = value.split('/').filter((part) => part.length > 0)
  return parts.length > 0 ? parts[parts.length - 1] : ''
}

function sanitizePathOutput(value) {
  const stripped = stripUnsafeCharacters(value)
  const secrets = applySecretRules(stripped.text)
  return truncateToBytes(secrets.text, PATH_FIELD_BYTES).text
}

/** Stable, non-reversible fingerprint of an exact command line. */
function hashCommandText(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, HASH_HEX_LENGTH)
}

/**
 * Normalize a path to workspace-relative form or `outside:<basename>`.
 * Never resolves against the filesystem (purity), so `..` is treated as an
 * escape attempt and collapsed to its basename.
 * @returns {{ path: string, note: null | 'path_normalized' | 'path_outside_workspace' } | null}
 */
function toWorkspacePath(raw, workspaceRoot) {
  if (typeof raw !== 'string') return null
  let value = raw.trim()
  if (!value) return null

  const hadFileScheme = FILE_URL_PREFIX_RE.test(value)
  if (hadFileScheme) value = value.replace(FILE_URL_PREFIX_RE, '')
  // ACP diff payloads render some Windows paths as `/E:/...` (leading slash).
  value = value.replace(/^\/([A-Za-z]:[\\/])/, '$1')

  const absolute = hadFileScheme || WINDOWS_ABSOLUTE_RE.test(value) || value.startsWith('/') || value.startsWith('\\\\')
  const unified = unifySlashes(value)
  if (!unified) return null

  const finish = (pathValue, note) => ({ path: sanitizePathOutput(pathValue), note })

  if (URL_WITH_SCHEME_RE.test(unified)) {
    return finish(`outside:${basenameOf(unified)}`, 'path_outside_workspace')
  }

  const segments = unified.split('/').filter((segment) => segment.length > 0)
  if (segments.includes('..')) {
    return finish(`outside:${basenameOf(unified)}`, 'path_outside_workspace')
  }

  const rootUnified =
    typeof workspaceRoot === 'string' && workspaceRoot.trim().length > 0
      ? unifySlashes(workspaceRoot.trim())
      : ''

  if (rootUnified) {
    const lowerValue = unified.toLowerCase()
    const lowerRoot = rootUnified.toLowerCase()
    if (lowerValue === lowerRoot) return finish(WORKSPACE_PLACEHOLDER, 'path_normalized')
    // Chunk boundaries can cut the root itself (`E:/.../project-` or just `E:`).
    // Mask the fragment instead of exposing it as `outside:<dir>`.
    if (lowerRoot.startsWith(lowerValue)) {
      return finish(WORKSPACE_PLACEHOLDER, 'path_normalized')
    }
    if (lowerValue.startsWith(`${lowerRoot}/`)) {
      return finish(unified.slice(rootUnified.length + 1), absolute ? 'path_normalized' : null)
    }
  } else if (!absolute) {
    return finish(segments.join('/'), null)
  }

  return finish(`outside:${basenameOf(unified)}`, 'path_outside_workspace')
}

function scrubPathsInText(text, workspaceRoot) {
  let normalizedHits = 0
  let outsideHits = 0
  const run = (input, re) =>
    input.replace(re, (match) => {
      const resolved = toWorkspacePath(match, workspaceRoot)
      if (!resolved) return match
      if (resolved.note === 'path_outside_workspace') outsideHits += 1
      else normalizedHits += 1
      return resolved.path
    })

  let out = run(text, FILE_URL_RE)
  out = run(out, DRIVE_PATH_RE)
  out = run(out, UNC_PATH_RE)
  out = run(out, POSIX_USER_PATH_RE)

  // Last resort for paths split across ACP chunks: the chunk carries only the
  // root tail (no drive letter), so no absolute-path rule can match it.
  for (const pattern of workspaceTailPatterns(workspaceRoot)) {
    out = out.replace(pattern.re, () => {
      normalizedHits += 1
      return ''
    })
  }

  return { text: out, normalizedHits, outsideHits }
}

/**
 * Sanitize one text field. Returns the cleaned text plus redaction entries
 * (without field names; the caller attaches the source field).
 */
function sanitizeText(text, options = {}) {
  if (typeof text !== 'string' || text.length === 0) {
    return { text: '', redactions: [], truncated: false }
  }

  const workspaceRoot = typeof options.workspaceRoot === 'string' ? options.workspaceRoot : ''
  const maxBytes = normalizeMaxBytes(options.maxBytes)
  const redactions = []
  const note = (why, hits) => {
    if (hits > 0) redactions.push({ why, hits })
  }

  let source = text
  const hardCut = cutToBytes(source, HARD_INPUT_BYTES)
  if (hardCut.removed > 0) {
    source = hardCut.text
    note('truncated', hardCut.removed)
  }

  const stripped = stripUnsafeCharacters(source)
  note('control_chars', stripped.hits)

  const scrubbed = scrubPathsInText(stripped.text, workspaceRoot)
  note('path_normalized', scrubbed.normalizedHits)
  note('path_outside_workspace', scrubbed.outsideHits)

  const secrets = applySecretRules(scrubbed.text)
  note('secret_pattern', secrets.hits)

  const truncated = truncateToBytes(secrets.text, maxBytes)
  note('truncated', truncated.hits)

  return { text: truncated.text, redactions, truncated: truncated.truncated }
}

/**
 * Redact a free-text value (message body, title, thought text, ...).
 * Non-string input fails safe to an empty string.
 * @param {unknown} text
 * @param {{ workspaceRoot?: string, maxBytes?: number }} [opts]
 * @returns {string}
 */
export function redactText(text, opts = {}) {
  return sanitizeText(text, opts).text
}

// ---------------------------------------------------------------------------
// Tool-call extraction (commands / files / unknown tools)
// ---------------------------------------------------------------------------

function tokenize(line) {
  const tokens = []
  let current = ''
  let quote = null
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null
      else current += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += char
  }
  if (current) tokens.push(current)
  return tokens
}

function commandSource(raw) {
  if (!raw) return null
  for (const key of ['CommandLine', 'commandLine', 'command', 'cmd']) {
    if (!Object.hasOwn(raw, key)) continue
    const value = raw[key]
    if (typeof value === 'string' && value.trim().length > 0) return { text: value, key }
    if (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((part) => typeof part === 'string')
    ) {
      return { text: value.join(' '), key }
    }
  }
  if (
    Array.isArray(raw.argv) &&
    raw.argv.length > 0 &&
    raw.argv.every((part) => typeof part === 'string')
  ) {
    return { text: raw.argv.join(' '), key: 'argv' }
  }
  return null
}

function commandInfo(raw, name) {
  const source = commandSource(raw)
  const named = typeof name === 'string' && COMMAND_TOOL_NAMES.has(name)
  if (!source && !named) return null

  const text = source ? source.text : ''
  const tokens = tokenize(text)
  const argv0Raw = tokens.length > 0 ? basenameOf(unifySlashes(tokens[0])) : ''
  return {
    argv0: sanitizePathOutput(argv0Raw) || null,
    argc: tokens.length,
    hash: text ? hashCommandText(text) : null,
    field: source ? `rawInput.${source.key}` : 'rawInput',
  }
}

function firstEntry(object, keys, predicate) {
  if (!object) return null
  for (const key of keys) {
    if (Object.hasOwn(object, key) && predicate(object[key])) return { key, value: object[key] }
  }
  return null
}

function fileInfo(raw, fallbackPath, cleaners, note) {
  const pathEntry = firstEntry(
    raw,
    FILE_PATH_KEYS,
    (value) => typeof value === 'string' && value.trim().length > 0,
  )
  const contentEntry = firstEntry(raw, FILE_CONTENT_KEYS, (value) => typeof value === 'string')
  if (!pathEntry && !fallbackPath && !contentEntry) return null

  const info = {}
  if (pathEntry) {
    const resolved = cleaners.cleanPath(pathEntry.value, `rawInput.${pathEntry.key}`)
    if (resolved) info.path = resolved
  } else if (fallbackPath) {
    info.path = fallbackPath
  }
  if (contentEntry) {
    // Size only. The body itself is never copied into the envelope.
    info.bytes = Buffer.byteLength(contentEntry.value, 'utf8')
    note(`rawInput.${contentEntry.key}`, 'file_body', 1)
  }
  return Object.keys(info).length > 0 ? info : null
}

function inputKeysOf(raw) {
  const keys = []
  for (const key of Object.keys(raw)) {
    if (keys.length >= MAX_INPUT_KEYS) break
    if (!IDENTIFIER_RE.test(key)) continue
    if (BLOCKED_INPUT_KEYS.has(key)) continue
    if (applySecretRules(key).hits > 0) continue
    keys.push(key)
  }
  return keys
}

function outputTextOf(update) {
  const rawOutput = update.rawOutput
  if (rawOutput && typeof rawOutput === 'object') {
    for (const key of ['output', 'text', 'stdout', 'stderr']) {
      if (
        Object.hasOwn(rawOutput, key) &&
        typeof rawOutput[key] === 'string' &&
        rawOutput[key].length > 0
      ) {
        return rawOutput[key]
      }
    }
  } else if (typeof rawOutput === 'string' && rawOutput.length > 0) {
    return rawOutput
  }

  const contentArray = Array.isArray(update.content)
    ? update.content.slice(0, MAX_ARRAY_ITEMS)
    : []
  for (const entry of contentArray) {
    if (!entry || typeof entry !== 'object') continue
    if (typeof entry.text === 'string' && entry.text.length > 0) return entry.text
    if (
      entry.content &&
      typeof entry.content === 'object' &&
      typeof entry.content.text === 'string' &&
      entry.content.text.length > 0
    ) {
      return entry.content.text
    }
  }
  return ''
}

function textOf(update) {
  const content = update.content
  if (typeof content === 'string') return content
  if (content && typeof content === 'object' && typeof content.text === 'string') return content.text
  if (typeof update.text === 'string') return update.text
  if (typeof update.message === 'string') return update.message
  return ''
}

function cleanToken(value, field, note) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (!TOKEN_RE.test(trimmed)) {
    note(field, 'unsafe_token', 1)
    return null
  }
  if (applySecretRules(trimmed).hits > 0) {
    note(field, 'secret_pattern', 1)
    return null
  }
  return trimmed
}

// ---------------------------------------------------------------------------
// Payload builders
// ---------------------------------------------------------------------------

function createCleaner(ctx, note) {
  const workspaceRoot = typeof ctx.workspaceRoot === 'string' ? ctx.workspaceRoot : ''
  const maxBytes = normalizeMaxBytes(ctx.maxBytes)

  const clean = (value, field, fieldMaxBytes = maxBytes) => {
    const result = sanitizeText(value, { workspaceRoot, maxBytes: fieldMaxBytes })
    for (const entry of result.redactions) note(field, entry.why, entry.hits)
    return { text: result.text, truncated: result.truncated }
  }

  const cleanPath = (value, field) => {
    const result = toWorkspacePath(value, workspaceRoot)
    if (!result) return null
    if (result.note) note(field, result.note, 1)
    return result.path
  }

  return { clean, cleanPath }
}

function textPayload(update, cleaners) {
  const cleaned = cleaners.clean(textOf(update), 'content.text')
  return { text: cleaned.text, truncated: cleaned.truncated }
}

function thoughtPayload(update, ctx, cleaners, note) {
  // Default deny: thoughts can restate credentials or absolute paths.
  if (ctx.includeThought !== true) {
    note('content.text', 'thought_withheld', 1)
    return { withheld: true }
  }
  return textPayload(update, cleaners)
}

function counter(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0
}

function usagePayload(update) {
  return { used: counter(update.used), size: counter(update.size) }
}

function configPayload(update, cleaners, note) {
  const options = Array.isArray(update.configOptions) ? update.configOptions : []
  const items = []
  let detailsDropped = 0

  for (const option of options.slice(0, MAX_ARRAY_ITEMS)) {
    if (!option || typeof option !== 'object') continue
    const id = cleanToken(option.id, 'configOptions.id', note)
    if (!id) continue

    const item = { id }
    if (typeof option.currentValue === 'string') {
      item.currentValue = cleaners.clean(
        option.currentValue,
        `configOptions.${id}.currentValue`,
        256,
      ).text
    } else if (typeof option.currentValue === 'number' && Number.isFinite(option.currentValue)) {
      item.currentValue = String(option.currentValue)
    }
    if (option.description !== undefined || Array.isArray(option.options)) detailsDropped += 1
    items.push(item)
  }

  if (detailsDropped > 0) note('configOptions', 'detail_dropped', detailsDropped)
  return { event: 'config_option', count: options.length, options: items }
}

function availableCommandsPayload(update, note) {
  const commands = Array.isArray(update.availableCommands) ? update.availableCommands : []
  // Real payload is ~106KB per turn; keep a count only (plan R8).
  if (commands.length > 0) note('availableCommands', 'bulk_body', commands.length)
  return { event: 'available_commands', count: commands.length }
}

function metaPayload(update, sourceKind, cleaners, note) {
  switch (sourceKind) {
    case 'session_info_update':
      return { event: 'session_info', title: cleaners.clean(update.title, 'title').text }
    case 'current_mode_update': {
      const raw = update.currentModeId ?? update.modeId ?? update.mode
      return { event: 'current_mode', modeId: cleanToken(raw, 'currentModeId', note) }
    }
    case 'config_option_update':
      return configPayload(update, cleaners, note)
    case 'available_commands_update':
      return availableCommandsPayload(update, note)
    default:
      return {}
  }
}

function toolPayload(update, ctx, cleaners, note) {
  const raw =
    update.rawInput && typeof update.rawInput === 'object' && !Array.isArray(update.rawInput)
      ? update.rawInput
      : null

  const payload = {}
  const callId = cleanToken(update.toolCallId, 'toolCallId', note)
  const name = cleanToken(update.name, 'name', note)
  const toolKind = cleanToken(update.kind, 'kind', note)
  const status = cleanToken(update.status, 'status', note)
  if (callId) payload.callId = callId
  if (name) payload.name = name
  if (toolKind) payload.kind = toolKind
  if (status) payload.status = status

  const locations = Array.isArray(update.locations) ? update.locations : []
  const locationPaths = []
  for (let index = 0; index < Math.min(locations.length, MAX_ARRAY_ITEMS); index += 1) {
    const entry = locations[index]
    const rawPath = entry && typeof entry === 'object' ? entry.path : null
    const resolved = cleaners.cleanPath(rawPath, `locations[${index}].path`)
    if (resolved) locationPaths.push(resolved)
  }
  if (locationPaths.length > 0) payload.locations = locationPaths

  const command = commandInfo(raw, name)
  const file = fileInfo(raw, locationPaths[0], cleaners, note)
  const titleRaw = typeof update.title === 'string' ? update.title : ''

  if (command) {
    payload.command = { argv0: command.argv0, argc: command.argc, hash: command.hash }
    payload.title = command.argv0 || name || 'command'
    note(command.field, 'command_args', 1)
    if (titleRaw.trim().length > 0) note('title', 'command_text', 1)
  } else {
    const title = cleaners.clean(titleRaw, 'title')
    if (title.text) payload.title = title.text
    if (file) payload.file = file
    else if (raw) {
      payload.inputKeys = inputKeysOf(raw)
      note('rawInput', 'input_withheld', 1)
    }
  }

  const contentArray = Array.isArray(update.content) ? update.content : []
  if (contentArray.length > 0) {
    const looksLikeFileBody = contentArray.some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        (typeof entry.newText === 'string' || entry.type === 'diff'),
    )
    note('content', looksLikeFileBody ? 'file_body' : 'output_withheld', 1)
  }

  if (update.rawOutput !== undefined) {
    if (ctx.includeToolOutput === true) {
      const outputText = outputTextOf(update)
      if (outputText) {
        const cleaned = cleaners.clean(outputText, 'rawOutput')
        payload.output = { text: cleaned.text, truncated: cleaned.truncated }
      } else {
        note('rawOutput', 'output_withheld', 1)
      }
    } else {
      note('rawOutput', 'output_withheld', 1)
    }
  }

  return payload
}

// ---------------------------------------------------------------------------
// Envelope
// ---------------------------------------------------------------------------

function unwrapEvent(event) {
  if (!event || typeof event !== 'object') return null
  const update = event.update
  if (update && typeof update === 'object' && !Array.isArray(update)) return update
  return event
}

function failClosed() {
  return {
    v: ENVELOPE_VERSION,
    kind: 'unknown',
    payload: {},
    redactions: [{ field: 'event', why: 'redaction_error', hits: 1 }],
  }
}

function buildEnvelope(event, ctx) {
  const redactions = []
  const note = (field, why, hits = 1) => {
    if (!Number.isFinite(hits) || hits <= 0) return
    redactions.push({ field, why, hits: Math.floor(hits) })
  }

  const update = unwrapEvent(event)
  if (!update) {
    note('event', 'invalid_event', 1)
    return { v: ENVELOPE_VERSION, kind: 'unknown', payload: {}, redactions }
  }

  const context = ctx && typeof ctx === 'object' ? ctx : {}
  const cleaners = createCleaner(context, note)
  const sourceKind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : ''
  const kind = Object.hasOwn(EVENT_KIND, sourceKind) ? EVENT_KIND[sourceKind] : 'unknown'

  let payload
  switch (kind) {
    case 'message':
      payload = textPayload(update, cleaners)
      break
    case 'thought':
      payload = thoughtPayload(update, context, cleaners, note)
      break
    case 'tool':
      payload = toolPayload(update, context, cleaners, note)
      break
    case 'usage':
      payload = usagePayload(update)
      break
    case 'meta':
      payload = metaPayload(update, sourceKind, cleaners, note)
      break
    default: {
      note('update', 'unknown_event', 1)
      const safeKind = cleanToken(sourceKind, 'sessionUpdate', note)
      payload = safeKind ? { sourceKind: safeKind } : {}
      break
    }
  }

  return { v: ENVELOPE_VERSION, kind, payload, redactions }
}

/**
 * Build the only representation a client is allowed to see for one ACP event.
 *
 * @param {unknown} event Raw `session/update` object, or an ACP message
 *   wrapper shaped `{ sessionId, update }`.
 * @param {{ includeThought?: boolean, includeToolOutput?: boolean,
 *           workspaceRoot?: string, maxBytes?: number }} [ctx]
 * @returns {{ v: 1, kind: string, payload: object,
 *             redactions: Array<{ field: string, why: string, hits: number }> }}
 */
export function redactEvent(event, ctx = {}) {
  try {
    return buildEnvelope(event, ctx)
  } catch {
    // Never echo the error: it may contain the very fields we are hiding.
    return failClosed()
  }
}

// ---------------------------------------------------------------------------
// Normalized-event egress (integration stage: normalize → redactNormalizedEvent)
//
// Input is lib/acp/normalize.mjs output: { type: 'message' | 'thought' |
// 'tool' | 'usage' | 'meta' | 'notice', ... }. Normalize already drops raw
// payloads by default, but its tool `title` is exactly what agy sent — for
// `run_command` that is the command line ("Start-Sleep -Seconds 120") — and it
// forwards `text`/`title` unscrubbed. This layer is the egress boundary:
// whitelist fields, scrub text, and degrade execute titles to argv0.
// ---------------------------------------------------------------------------

const NORMALIZED_TYPES = new Set(['message', 'thought', 'tool', 'usage', 'meta', 'notice'])
const NORMALIZED_NOTICE_KEYS = new Set(['type', 'code', 'count', 'updateType', 'sessionId'])

function nonNegativeInt(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null
}

function normalizedTextPayload(event, cleaners) {
  const cleaned = cleaners.clean(event.text, 'text')
  const payload = { text: cleaned.text, truncated: cleaned.truncated }
  const chunks = nonNegativeInt(event.chunks)
  if (chunks !== null) payload.chunks = chunks
  const bytes = nonNegativeInt(event.bytes)
  if (bytes !== null) payload.bytes = bytes
  return payload
}

function normalizedThoughtPayload(event, ctx, cleaners, note) {
  if (ctx.includeThought !== true) {
    note('text', 'thought_withheld', 1)
    return { withheld: true }
  }
  return normalizedTextPayload(event, cleaners)
}

function normalizedUsagePayload(event) {
  const used = counter(event.used)
  const size = counter(event.size)
  const fraction = size > 0 ? Math.min(1, used / size) : null
  return { used, size, fraction }
}

function normalizedConfigValue(event, cleaners) {
  const value = {}
  const source =
    event.value && typeof event.value === 'object' && !Array.isArray(event.value) ? event.value : {}

  for (const [key, item] of Object.entries(source).slice(0, MAX_INPUT_KEYS)) {
    if (!IDENTIFIER_RE.test(key) || BLOCKED_INPUT_KEYS.has(key)) continue
    if (typeof item === 'string') {
      value[key] = cleaners.clean(item, `value.${key}`, 256).text
    } else if (typeof item === 'number' && Number.isFinite(item)) {
      value[key] = item
    } else if (typeof item === 'boolean') {
      value[key] = item
    }
    // Nested objects/arrays are outside the whitelist and are dropped.
  }

  const keys = []
  if (Array.isArray(event.rawKeys)) {
    for (const key of event.rawKeys.slice(0, MAX_INPUT_KEYS)) {
      if (typeof key !== 'string') continue
      if (!IDENTIFIER_RE.test(key) || BLOCKED_INPUT_KEYS.has(key)) continue
      keys.push(key)
    }
  }

  return { value, keys }
}

function normalizedMetaPayload(event, cleaners, note) {
  switch (event.key) {
    case 'title':
      return { key: 'title', value: cleaners.clean(event.value, 'value').text }
    case 'mode':
      return { key: 'mode', value: cleanToken(event.value, 'value', note) }
    case 'config': {
      const { value, keys } = normalizedConfigValue(event, cleaners)
      return { key: 'config', value, keys }
    }
    default:
      note('key', 'unknown_meta', 1)
      return {}
  }
}

function normalizedNoticePayload(event, note) {
  const code = cleanToken(event.code, 'code', note)
  if (!code) return {}

  const payload = { code }
  const count = nonNegativeInt(event.count)
  if (count !== null) payload.count = count
  const updateType = cleanToken(event.updateType, 'updateType', note)
  if (updateType) payload.updateType = updateType

  for (const key of Object.keys(event)) {
    if (!NORMALIZED_NOTICE_KEYS.has(key)) {
      note('notice', 'body_withheld', 1)
      break
    }
  }
  return payload
}

function normalizedToolPayload(event, cleaners, note) {
  const payload = {}
  const callId = cleanToken(event.callId, 'callId', note)
  const name = cleanToken(event.name, 'name', note)
  const toolKind = cleanToken(event.kind, 'kind', note)
  const status = cleanToken(event.status, 'status', note)
  if (callId) payload.callId = callId
  if (name) payload.name = name
  if (toolKind) payload.kind = toolKind
  if (status) payload.status = status

  const counters = [
    ['contentBytes', 'contentBytes'],
    ['contentCount', 'contentCount'],
    ['rawInputBytes', 'inputBytes'],
    ['rawOutputBytes', 'outputBytes'],
  ]
  for (const [sourceKey, targetKey] of counters) {
    const value = nonNegativeInt(event[sourceKey])
    if (value !== null) payload[targetKey] = value
  }

  // Body-bearing fields exist only when an upstream caller opted into keepRaw.
  // This layer never emits them, regardless of that option.
  if (event.contentText !== undefined) note('contentText', 'content_withheld', 1)
  if (event.raw !== undefined) note('raw', 'raw_withheld', 1)
  if (event.input !== undefined || event.output !== undefined) note('input', 'input_withheld', 1)

  const isExecute = toolKind === 'execute' || (name !== null && COMMAND_TOOL_NAMES.has(name))
  const titleRaw = typeof event.title === 'string' ? event.title : ''

  if (isExecute) {
    // The normalized title for execute tools is the command line verbatim.
    // Degrade it to argv0 and keep only the non-reversible descriptor.
    const tokens = tokenize(titleRaw)
    const argv0Raw = tokens.length > 0 ? basenameOf(unifySlashes(tokens[0])) : ''
    const argv0 = sanitizePathOutput(argv0Raw) || null
    payload.command = {
      argv0,
      argc: tokens.length,
      hash: titleRaw.trim().length > 0 ? hashCommandText(titleRaw) : null,
    }
    payload.title = argv0 || name || 'command'
    if (titleRaw.trim().length > 0) note('title', 'command_text', 1)
  } else {
    const title = cleaners.clean(titleRaw, 'title')
    if (title.text) payload.title = title.text
  }

  return payload
}

function buildNormalizedEnvelope(event, ctx) {
  const redactions = []
  const note = (field, why, hits = 1) => {
    if (!Number.isFinite(hits) || hits <= 0) return
    redactions.push({ field, why, hits: Math.floor(hits) })
  }

  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    note('event', 'invalid_event', 1)
    return { v: ENVELOPE_VERSION, kind: 'unknown', payload: {}, redactions }
  }

  const context = ctx && typeof ctx === 'object' ? ctx : {}
  const cleaners = createCleaner(context, note)
  const sourceType = typeof event.type === 'string' ? event.type : ''

  if (!NORMALIZED_TYPES.has(sourceType)) {
    note('type', 'unknown_type', 1)
    const safeType = cleanToken(sourceType, 'type', note)
    return {
      v: ENVELOPE_VERSION,
      kind: 'unknown',
      payload: safeType ? { sourceType: safeType } : {},
      redactions,
    }
  }

  let payload
  switch (sourceType) {
    case 'message':
      payload = normalizedTextPayload(event, cleaners)
      break
    case 'thought':
      payload = normalizedThoughtPayload(event, context, cleaners, note)
      break
    case 'tool':
      payload = normalizedToolPayload(event, cleaners, note)
      break
    case 'usage':
      payload = normalizedUsagePayload(event)
      break
    case 'meta':
      payload = normalizedMetaPayload(event, cleaners, note)
      break
    default:
      payload = normalizedNoticePayload(event, note)
      break
  }

  return { v: ENVELOPE_VERSION, kind: sourceType, payload, redactions }
}

/**
 * Egress redaction for lib/acp/normalize.mjs events (integration order:
 * normalize first, then redact). Same envelope as `redactEvent`.
 *
 * @param {unknown} event Normalized event `{ type, ... }` (see normalize.mjs).
 * @param {{ includeThought?: boolean, workspaceRoot?: string,
 *           maxBytes?: number }} [ctx]
 * @returns {{ v: 1, kind: string, payload: object,
 *             redactions: Array<{ field: string, why: string, hits: number }> }}
 */
export function redactNormalizedEvent(event, ctx = {}) {
  try {
    return buildNormalizedEnvelope(event, ctx)
  } catch {
    // Never echo the error: it may contain the very fields we are hiding.
    return failClosed()
  }
}

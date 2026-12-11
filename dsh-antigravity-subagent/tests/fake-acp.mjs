#!/usr/bin/env node
/**
 * Fake ACP agent (stands in for `agy acp`). Speaks NDJSON JSON-RPC on stdio exactly like
 * an ACP v1 agent: `initialize` / `session/new` / `session/prompt` requests from the
 * client, `session/update` notifications and `session/request_permission` requests back
 * to the client, `session/cancel` notification in.
 *
 * It is a *fixture*, not product code: every behavior is selected by env vars written by
 * tests/fixtures/provider-harness.mjs so each contract test has a deterministic child.
 * It never talks to Google, never authenticates, never touches a model, and never writes
 * outside its own artifact directory.
 *
 * Env:
 *   FAKE_ACP_LOG_DIR            required; artifact dir (wire.ndjson + ready marker)
 *   FAKE_ACP_SCENARIO           success | hold | permission | initialize-error |
 *                               new-session-error | new-session-auth | session-no-id |
 *                               protocol-garbage | early-exit | prompt-error
 *   FAKE_ACP_STOP_REASON        end_turn | max_tokens | max_turn_requests | refusal | cancelled
 *   FAKE_ACP_CHUNKS             JSON string[] of assistant text chunks
 *   FAKE_ACP_TOOL_TITLE         title of the tool_call update the child emits
 *   FAKE_ACP_PERMISSION_OPTIONS JSON array of {optionId,name,kind}
 *   FAKE_ACP_PERMISSION_TOOL_KIND  ACP tool kind for the permission request
 *   FAKE_ACP_ERROR_SECRET       string embedded in child error messages (must never leak)
 *
 * Wire log line shapes: {ts, dir: 'in'|'out'|'event'|'raw', ...}. Tests read events only.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const EXIT = {
  initializeError: 3,
  newSessionError: 4,
  protocolGarbage: 5,
  promptError: 6,
  earlyExit: 7,
  sessionWithoutId: 8,
}

function cfg() {
  return {
    logDir: process.env.FAKE_ACP_LOG_DIR ?? '',
    scenario: process.env.FAKE_ACP_SCENARIO ?? 'success',
    stopReason: process.env.FAKE_ACP_STOP_REASON || undefined,
    chunks: parseJson(process.env.FAKE_ACP_CHUNKS, ['ok']),
    toolTitle: process.env.FAKE_ACP_TOOL_TITLE ?? '',
    permissionOptions: parseJson(process.env.FAKE_ACP_PERMISSION_OPTIONS, [
      { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
    ]),
    permissionToolKind: process.env.FAKE_ACP_PERMISSION_TOOL_KIND ?? 'edit',
    secret: process.env.FAKE_ACP_ERROR_SECRET ?? '',
  }
}

function parseJson(value, fallback) {
  if (typeof value !== 'string' || value.length === 0) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function textOfPrompt(blocks) {
  if (!Array.isArray(blocks)) return ''
  return blocks
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('')
}

export function runFakeAcpServer({ argv = [] } = {}) {
  const config = cfg()
  if (!config.logDir) {
    process.stderr.write('fake-acp: FAKE_ACP_LOG_DIR is required\n')
    process.exit(64)
  }
  const pid = process.pid
  const runDir = path.join(config.logDir, `pid-${pid}`)
  fs.mkdirSync(runDir, { recursive: true })
  const wirePath = path.join(runDir, 'wire.ndjson')
  const readyPath = path.join(runDir, 'ready')
  const pendingClientRequests = new Map()
  const cancelWaiters = []
  let nextClientRequestId = 9100
  let sessionId = ''

  function log(entry) {
    fs.appendFileSync(wirePath, `${JSON.stringify({ ts: Date.now(), ...entry })}\n`)
  }
  function event(kind, fields = {}) {
    log({ dir: 'event', kind, ...fields })
  }
  function sendRaw(text) {
    process.stdout.write(text)
  }
  function send(message) {
    log({ dir: 'out', msg: message })
    sendRaw(`${JSON.stringify(message)}\n`)
  }
  function respond(id, result) {
    send({ jsonrpc: '2.0', id, result })
  }
  function respondError(id, code, message) {
    send({ jsonrpc: '2.0', id, error: { code, message } })
  }
  function notify(method, params) {
    send({ jsonrpc: '2.0', method, params })
  }
  function requestClient(method, params) {
    const id = nextClientRequestId++
    return new Promise((resolve, reject) => {
      pendingClientRequests.set(id, { resolve, reject })
      send({ jsonrpc: '2.0', id, method, params })
    })
  }
  /** Flush stdout before exiting so a fixed exit code always arrives with its message. */
  function flushAndExit(code) {
    process.stdout.write('', () => process.exit(code))
  }
  function exitFromEventLoop(code = 0) {
    process.exit(code)
  }
  function emitChunk(text) {
    notify('session/update', {
      sessionId,
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
    })
  }
  function emitChunks() {
    for (const chunk of config.chunks) emitChunk(chunk)
  }
  function emitToolTraffic() {
    if (!config.toolTitle) return
    notify('session/update', {
      sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: `tool-${pid}`,
        title: config.toolTitle,
        kind: 'read',
        status: 'pending',
        rawInput: { path: config.toolTitle },
      },
    })
    event('tool-call', { title: config.toolTitle })
    notify('session/update', {
      sessionId,
      update: { sessionUpdate: 'tool_call_update', toolCallId: `tool-${pid}`, status: 'completed' },
    })
  }

  async function permissionFlow(promptRequestId) {
    const toolCall = {
      toolCallId: `tool-${pid}`,
      title: config.toolTitle || 'Edit file',
      kind: config.permissionToolKind,
    }
    event('permission-request', { toolCallId: toolCall.toolCallId, toolKind: toolCall.kind })
    let outcome
    try {
      const response = await requestClient('session/request_permission', {
        sessionId,
        toolCall,
        options: config.permissionOptions,
      })
      outcome = response?.outcome ?? { outcome: 'cancelled' }
    } catch (error) {
      event('permission-outcome-error', { message: String(error?.message ?? error) })
      outcome = { outcome: 'cancelled' }
    }
    event('permission-outcome', { outcome })
    emitChunk(
      outcome.outcome === 'selected'
        ? `permission-selected-${outcome.optionId}`
        : 'permission-cancelled',
    )
    respond(promptRequestId, { stopReason: config.stopReason ?? 'end_turn' })
  }

  async function holdUntilCancel(promptRequestId) {
    emitChunks()
    fs.writeFileSync(readyPath, 'prompt-started\n')
    await new Promise((resolve) => {
      if (cancelWaiters.length === 0) cancelWaiters.push(resolve)
    })
    respond(promptRequestId, { stopReason: 'cancelled' })
    flushAndExit(0)
  }

  async function onInitialize(id, params) {
    switch (config.scenario) {
      case 'initialize-error':
        respondError(id, -32603, `initialize failed: ${config.secret || 'no details'}`)
        flushAndExit(EXIT.initializeError)
        return
      case 'protocol-garbage':
        log({ dir: 'raw', raw: '<<not-ndjson>>' })
        sendRaw('<<not-ndjson>>\n')
        flushAndExit(EXIT.protocolGarbage)
        return
      default:
        respond(id, {
          protocolVersion: typeof params?.protocolVersion === 'number' ? params.protocolVersion : 1,
          agentCapabilities: { loadSession: false },
          authMethods:
            config.scenario === 'new-session-auth'
              ? [{ id: 'oauth', name: 'OAuth', description: 'fake oauth' }]
              : [],
        })
    }
  }

  async function onNewSession(id, params) {
    const cwd = typeof params?.cwd === 'string' ? params.cwd : ''
    log({ dir: 'event', kind: 'session-request', cwd })
    switch (config.scenario) {
      case 'new-session-error':
        respondError(id, -32603, `newSession failed: ${config.secret || 'no details'}`)
        flushAndExit(EXIT.newSessionError)
        return
      case 'new-session-auth':
        respondError(id, -32001, `authentication required: ${config.secret || 'no credentials'}`)
        flushAndExit(EXIT.newSessionError)
        return
      case 'session-no-id':
        respond(id, {})
        flushAndExit(EXIT.sessionWithoutId)
        return
      default: {
        sessionId = `fake-${pid}`
        event('session', { sessionId, cwd })
        respond(id, { sessionId })
      }
    }
  }

  async function onPrompt(id, params) {
    sessionId = typeof params?.sessionId === 'string' ? params.sessionId : sessionId
    const promptText = textOfPrompt(params?.prompt)
    event('prompt', { sessionId, text: promptText })
    switch (config.scenario) {
      case 'prompt-error':
        emitChunks()
        respondError(id, -32603, `prompt failed: ${config.secret || 'no details'}`)
        flushAndExit(EXIT.promptError)
        return
      case 'hold':
        await holdUntilCancel(id)
        return
      case 'permission':
        await permissionFlow(id)
        return
      default:
        emitChunks()
        emitToolTraffic()
        respond(id, { stopReason: config.stopReason ?? 'end_turn' })
    }
  }

  function handleClientResponse(message) {
    const pending = pendingClientRequests.get(message.id)
    if (pending === undefined) return
    pendingClientRequests.delete(message.id)
    if (message.error !== undefined) pending.reject(new Error(String(message.error?.message ?? 'client error')))
    else pending.resolve(message.result)
  }

  function handleCancel(message) {
    event('cancel-received', { sessionId: message?.params?.sessionId })
    const waiters = cancelWaiters.splice(0)
    for (const resolve of waiters) resolve()
  }

  function dispatch(message) {
    if (message === null || typeof message !== 'object') return
    if (message.id !== undefined && (message.result !== undefined || message.error !== undefined)) {
      handleClientResponse(message)
      return
    }
    if (typeof message.method !== 'string') return
    if (message.id === undefined) {
      if (message.method === 'session/cancel') handleCancel(message)
      return
    }
    switch (message.method) {
      case 'initialize':
        void onInitialize(message.id, message.params)
        return
      case 'session/new':
        void onNewSession(message.id, message.params)
        return
      case 'session/prompt':
        void onPrompt(message.id, message.params)
        return
      case 'authenticate':
        respond(message.id, {})
        return
      default:
        respondError(message.id, -32601, `fake-acp: unknown method ${message.method}`)
    }
  }

  event('start', { pid, cwd: process.cwd(), argv, scenario: config.scenario })
  event('child-cwd', { cwd: process.cwd(), pid })

  if (config.scenario === 'early-exit') {
    flushAndExit(EXIT.earlyExit)
    return
  }

  process.stdin.setEncoding('utf8')
  let buffer = ''
  process.stdin.on('data', (chunk) => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index)
      buffer = buffer.slice(index + 1)
      index = buffer.indexOf('\n')
      if (line.trim().length === 0) continue
      let message
      try {
        message = JSON.parse(line)
      } catch {
        log({ dir: 'in', raw: line })
        continue
      }
      log({ dir: 'in', msg: message })
      dispatch(message)
    }
  })
  process.stdin.on('end', () => exitFromEventLoop(0))
  process.stdin.on('close', () => exitFromEventLoop(0))
  process.on('SIGTERM', () => exitFromEventLoop(0))
}

const isMain = (() => {
  try {
    const entry = process.argv[1]
    if (!entry) return false
    return path.resolve(entry) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
})()

if (isMain) runFakeAcpServer({ argv: process.argv.slice(2) })

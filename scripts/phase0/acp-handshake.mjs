#!/usr/bin/env node
/**
 * P0-B ACP 握手探针：直接驱动 `agy acp`（官方 ACP v1 server）。
 * 不依赖 DSH 会话，不读取/打印凭据；所有输出只写入 docs/evidence/phase0/。
 *
 * 用法：
 *   node scripts/phase0/acp-handshake.mjs [--prompt "..."] [--cwd <abs>]
 *        [--out <dir>] [--permission cancel|allow_once|allow_always] [--timeout 120]
 */
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { Readable, Writable } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const repo = path.resolve(import.meta.dirname, '..', '..');
const sdkFile = path.join(
  repo, 'docs', 'evidence', 'phase0', 'acp-client', 'node_modules',
  '@agentclientprotocol', 'sdk', 'dist', 'acp.js'
);
if (!fs.existsSync(sdkFile)) {
  console.error(`ACP SDK 未安装：${sdkFile}`);
  process.exit(3);
}
const sdk = await import(pathToFileURL(sdkFile).href);
const { ClientSideConnection, ndJsonStream, PROTOCOL_VERSION } = sdk;

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const prompt = arg('--prompt', 'Reply exactly: ACP_P0_OK. Do not use tools.');
const cwd = path.resolve(arg('--cwd', path.join(repo, 'docs', 'evidence', 'phase0', 'capsule')));
const outDir = path.resolve(arg('--out', path.join(repo, 'docs', 'evidence', 'phase0', 'acp-handshake', `run-${stamp}`)));
const permission = arg('--permission', 'cancel');
const sessionMode = arg('--session-mode', '');
const timeoutSec = Number(arg('--timeout', '120'));
const cancelAfterMs = Number(arg('--cancel-after', '0')) || 0;

fs.mkdirSync(cwd, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const agy = process.env.AGY_BIN || path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe');
if (!fs.existsSync(agy)) {
  console.error(`agy 未找到：${agy}`);
  process.exit(3);
}

let agyVersion = 'unknown';
try {
  agyVersion = execFileSync(agy, ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
} catch {}

// 子进程 env 白名单：不继承 DSH_* / GEMINI_* / GOOGLE_* / 代理 / key
const keep = [
  'PATH', 'SystemRoot', 'SystemDrive', 'WINDIR', 'ComSpec', 'PATHEXT',
  'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA',
  'HOMEDRIVE', 'HOMEPATH', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS'
];
const childEnv = Object.fromEntries(
  keep.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]])
);

const child = spawn(agy, ['acp', '--sandbox', '--disable-telemetry'], {
  cwd,
  env: childEnv,
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'pipe']
});

let stderr = '';
child.stderr.on('data', (d) => { stderr += d.toString(); });
child.on('error', (err) => { stderr += `\n[spawn error] ${err.message}`; });

const stream = ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout));

const updates = [];
const permissionRequests = [];

const clientImpl = {
  async requestPermission(params) {
    permissionRequests.push({
      sessionId: params.sessionId,
      toolCallId: params.toolCall?.toolCallId,
      kind: params.toolCall?.kind,
      title: params.toolCall?.title,
      options: (params.options || []).map((o) => ({ optionId: o.optionId, name: o.name, kind: o.kind })),
    });
    if (permission === 'cancel') {
      return { outcome: { outcome: 'cancelled' } };
    }
    const opt =
      (params.options || []).find((o) => o.kind === permission) ||
      (params.options || []).find((o) => o.kind === 'allow_once') ||
      (params.options || []).find((o) => o.kind === 'allow_always');
    if (!opt) return { outcome: { outcome: 'cancelled' } };
    return { outcome: { outcome: 'selected', optionId: opt.optionId } };
  },
  async sessionUpdate(params) {
    updates.push({ _t: Date.now() - started, ...params });
  }
};

const conn = new ClientSideConnection(() => clientImpl, stream);
const started = Date.now();

let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
}, timeoutSec * 1000);

function finalTextFromUpdates() {
  return updates
    .filter((u) => u?.update?.sessionUpdate === 'agent_message_chunk')
    .map((u) => {
      const c = u.update.content;
      return c?.type === 'text' ? c.text : '';
    })
    .join('');
}

let result;
try {
  const init = await conn.initialize({
    protocolVersion: PROTOCOL_VERSION,
    clientCapabilities: {}
  });
  const session = await conn.newSession({ cwd, mcpServers: [] });

  let modeSet;
  if (sessionMode) {
    modeSet = await conn.setSessionMode({ sessionId: session.sessionId, modeId: sessionMode });
  }

  let cancelSentAt = null;
  let cancelSettledAt = null;
  let cancelError = null;
  let cancelTimer = null;

  const promptPromise = conn.prompt({
    sessionId: session.sessionId,
    prompt: [{ type: 'text', text: prompt }]
  });

  if (cancelAfterMs > 0) {
    cancelTimer = setTimeout(async () => {
      cancelSentAt = Date.now();
      try {
        await conn.cancel({ sessionId: session.sessionId });
      } catch (err) {
        cancelError = String(err?.message || err);
      }
    }, cancelAfterMs);
  }

  const resp = await promptPromise;
  if (cancelSentAt) cancelSettledAt = Date.now();
  if (cancelTimer) clearTimeout(cancelTimer);

  const durationMs = Date.now() - started;
  const finalText = finalTextFromUpdates();

  if (child.exitCode === null) {
    child.stdin.end();
    await Promise.race([
      once(child, 'exit'),
      new Promise((r) => setTimeout(r, 5000))
    ]);
  }

  result = {
    schema: 'phase0.acp-handshake/v1',
    timestamp: new Date().toISOString(),
    durationMs,
    timedOut,
    agy,
    agyVersion,
    cwd,
    permission,
    promptSha256: crypto.createHash('sha256').update(prompt).digest('hex'),
    promptBytes: Buffer.byteLength(prompt),
    protocolVersion: PROTOCOL_VERSION,
    initialize: {
      protocolVersion: init?.protocolVersion,
      authMethods: init?.authMethods,
      agentCapabilities: init?.agentCapabilities
    },
    sessionId: session?.sessionId,
    modes: session?.modes,
    sessionMode: sessionMode || null,
    modeSet,
    cancelAfterMs,
    cancelSentAt,
    cancelSettledAt,
    cancelLatencyMs: cancelSentAt && cancelSettledAt ? cancelSettledAt - cancelSentAt : null,
    cancelError,
    stopReason: resp?.stopReason,
    usage: resp?.usage,
    finalText,
    permissionRequests,
    updateCount: updates.length,
    streamStats: {
      firstEventMs: updates.length ? updates[0]._t : null,
      lastEventMs: updates.length ? updates[updates.length - 1]._t : null,
      spanMs: updates.length ? updates[updates.length - 1]._t - updates[0]._t : null,
      kinds: updates.reduce((acc, u) => {
        const k = u?.update?.sessionUpdate;
        if (k) acc[k] = (acc[k] || 0) + 1;
        return acc;
      }, {}),
      arrivalMs: updates.map((u) => u._t)
    },
    exitCode: child.exitCode,
    stderrTail: stderr.slice(-4000)
  };
} catch (err) {
  result = {
    schema: 'phase0.acp-handshake/v1',
    timestamp: new Date().toISOString(),
    durationMs: Date.now() - started,
    timedOut,
    agy,
    agyVersion,
    cwd,
    permission,
    error: String(err?.message || err),
    stderrTail: stderr.slice(-4000),
    permissionRequests,
    updateCount: updates.length
  };
} finally {
  clearTimeout(timer);
  if (child.exitCode === null) {
    try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
  }
}

fs.writeFileSync(path.join(outDir, 'updates.ndjson'),
  updates.map((u) => JSON.stringify(u)).join('\n') + (updates.length ? '\n' : ''));
fs.writeFileSync(path.join(outDir, 'stderr.log'), stderr);
fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2));

console.log(JSON.stringify({
  ok: result.stopReason === 'end_turn' && (result.finalText || '').includes('ACP_P0_OK'),
  stopReason: result.stopReason,
  finalText: result.finalText,
  sessionId: result.sessionId,
  permissionRequests: result.permissionRequests.length,
  exitCode: result.exitCode,
  evidence: outDir,
  error: result.error
}, null, 2));

process.exit(result.stopReason === 'end_turn' && (result.finalText || '').includes('ACP_P0_OK') ? 0 : 2);

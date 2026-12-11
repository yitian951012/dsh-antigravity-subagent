/**
 * Test double for the `@deepseek-ai/dsh-subagent` seam utilities the ACP provider
 * imports at runtime. The real package is a peer dependency that is not installed next
 * to the provider in this workspace, so tests/fixtures/provider-harness.mjs maps the
 * bare import here (only when normal resolution fails).
 *
 * Source of truth: `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` `src/run.ts`:
 *   - `AssistantOutputFold`      — `fold.pushText(...)` on agent_message_chunk,
 *                                  `fold.collect()` returns ContentBlock[] | undefined
 *                                  (run.ts L415, L423/L478).
 *   - `settleRunResult`          — takes the attempt, collector, diagnostic collector,
 *                                  cancellation flag, error sink, and signal; returns a
 *                                  result that never rejects (run.ts L561-L595).
 *   - `subprocessRunHandle`      — wraps id/result/signal + abort/dispose wiring
 *                                  (run.ts L597-L617).
 *   - `assertUsableCwd`          — pre-spawn workspace validation called by the provider
 *                                  plugin (src/index.ts L98).
 *
 * These doubles intentionally implement only the documented observable contract. They
 * are NOT a substitute for the real package in production paths: when the real
 * `@deepseek-ai/dsh-subagent` resolves, the resolve hook prefers it and this file is
 * never loaded.
 */

import fs from 'node:fs'
import path from 'node:path'

/** Append-only assistant text fold; `collect()` is undefined until text arrives. */
export class AssistantOutputFold {
  #text = ''

  pushText(text) {
    if (typeof text === 'string' && text.length > 0) this.#text += text
  }

  collect() {
    return this.#text.length > 0 ? [{ type: 'text', text: this.#text }] : undefined
  }
}

/**
 * Mirror the provider-side workspace guard: absolute + existing directory. The real
 * implementation also checks platform usability; those extra rules belong to the seam
 * package and are exercised in real e2e, not here.
 */
export function assertUsableCwd(provider, field, cwd) {
  if (typeof cwd !== 'string' || cwd.length === 0) {
    throw new Error(`${provider}: ${field} must be a non-empty absolute path`)
  }
  if (!path.isAbsolute(cwd)) {
    throw new Error(`${provider}: ${field} must be an absolute path`)
  }
  let stat
  try {
    stat = fs.statSync(cwd)
  } catch {
    throw new Error(`${provider}: ${field} does not exist or is not accessible`)
  }
  if (!stat.isDirectory()) {
    throw new Error(`${provider}: ${field} is not a directory`)
  }
  return cwd
}

/**
 * One-shot settlement: the attempt resolves a result, the sink never rejects. On error,
 * local cancellation settles as `aborted` without failure detail; every other error
 * settles as `error` with the diagnostic the provider collected (empty output fallback).
 */
export function settleRunResult(spec) {
  return (async () => {
    try {
      return await spec.attempt()
    } catch (error) {
      const cancelled = typeof spec.cancelled === 'function' ? spec.cancelled() === true : false
      try {
        spec.onError?.(error instanceof Error ? error : new Error(String(error)), cancelled ? 'aborted' : 'error')
      } catch {
        // A failing observation sink must never replace the run outcome.
      }
      const output = typeof spec.collectOutput === 'function' ? spec.collectOutput() ?? [] : []
      if (cancelled) return { output, stopReason: 'aborted' }
      const diagnostic = typeof spec.collectDiagnostic === 'function' ? spec.collectDiagnostic() : undefined
      return {
        output,
        stopReason: 'error',
        ...(typeof diagnostic === 'string' ? { diagnostic } : {}),
      }
    }
  })()
}

/**
 * Run handle: id/result/signal plus idempotent dispose (provider teardown) and cancel
 * (provider abort channel). Tests only rely on `dispose()`; the real handle additionally
 * exposes the harness-managed range verbs.
 */
export function subprocessRunHandle(handle) {
  let disposal
  const run = {
    id: handle.id,
    result: handle.result,
    signal: handle.signal,
    requestCancel: handle.requestCancel,
    cancel: () => handle.requestCancel?.(),
    dispose: () => (disposal ??= Promise.resolve().then(() => handle.teardown?.())),
  }
  run[Symbol.asyncDispose] = () => run.dispose()
  return run
}

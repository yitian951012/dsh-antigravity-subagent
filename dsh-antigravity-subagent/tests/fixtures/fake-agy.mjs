#!/usr/bin/env node
/**
 * Fake `agy` CLI shim. Stands in for Google Antigravity's CLI so the ACP provider can be
 * spawned with the same argv shape the real `cordis.patch.yml` uses
 * (`--model gemini-4-hydrogen-high acp --sandbox --disable-telemetry`), without touching
 * the real CLI, credentials, network, or model quota.
 *
 * Only `acp` and `--version` are implemented. Anything else exits 64 so a misconfigured
 * test fails loudly instead of pretending to work.
 */

import { runFakeAcpServer } from '../fake-acp.mjs'

const argv = process.argv.slice(2)

if (argv.includes('--version') || argv.includes('-v')) {
  process.stdout.write('agy 1.5.22 (fake-acp fixture)\n')
  process.exit(0)
}

if (!argv.includes('acp')) {
  process.stderr.write(`fake-agy: unsupported argv ${JSON.stringify(argv)}; only "acp" is implemented\n`)
  process.exit(64)
}

runFakeAcpServer({ argv })

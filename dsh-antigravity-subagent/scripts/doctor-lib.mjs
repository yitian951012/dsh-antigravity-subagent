import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

function run(command, argv, timeout = 15000) {
  const result = spawnSync(command, argv, {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    shell: false
  })
  return {
    command: [command, ...argv].join(' '),
    status: result.status,
    stdout: (result.stdout || '').trim(),
    stderr: (result.stderr || '').trim(),
    error: result.error ? String(result.error.message || result.error) : null
  }
}

function resolveAgy() {
  const candidates = []
  if (process.env.AGY_BIN) candidates.push(process.env.AGY_BIN)
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'))
  }
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return { path: candidate, source: 'explicit/default' }
  }
  const where = process.platform === 'win32' ? run('where', ['agy']) : run('which', ['agy'])
  if (where.status === 0 && where.stdout) {
    return { path: where.stdout.split(/\r?\n/)[0].trim(), source: 'PATH' }
  }
  return { path: 'agy', source: 'PATH (unresolved)' }
}

/**
 * Read-only doctor. Never prints credentials and never calls `agy -p`.
 * @returns {{ok:boolean, timestamp:string, checks:Array<{name:string, ok:boolean, detail:string}>}}
 */
export function runDoctor() {
  const checks = []

  checks.push({ name: 'node', ok: true, detail: process.version })

  const dsh = process.platform === 'win32'
    ? run('cmd.exe', ['/d', '/s', '/c', 'dsh --version'])
    : run('dsh', ['--version'])
  checks.push({
    name: 'dsh',
    ok: dsh.status === 0,
    detail: dsh.status === 0 ? dsh.stdout : (dsh.error || dsh.stderr || 'dsh not found')
  })

  const agy = resolveAgy()
  const agyExists = agy.source !== 'PATH (unresolved)' && fs.existsSync(agy.path)
  checks.push({
    name: 'agy-path',
    ok: agyExists,
    detail: agyExists
      ? agy.path
      : `not found (source=${agy.source}); set AGY_BIN or add %LOCALAPPDATA%\\agy\\bin to PATH`
  })

  if (agyExists) {
    const version = run(agy.path, ['--version'])
    checks.push({
      name: 'agy-version',
      ok: version.status === 0,
      detail: version.status === 0 ? version.stdout : (version.error || version.stderr || 'agy --version failed')
    })

    const acp = run(agy.path, ['acp', '--help'])
    checks.push({
      name: 'agy-acp',
      ok: acp.status === 0,
      detail: acp.status === 0 ? 'ACP help exit 0' : (acp.error || acp.stderr || 'agy acp --help failed')
    })
  }

  return {
    ok: checks.every((c) => c.ok),
    timestamp: new Date().toISOString(),
    checks
  }
}

export function formatDoctorReport(report) {
  return report.checks
    .map((check) => `${check.ok ? 'OK  ' : 'FAIL'} ${check.name}: ${check.detail}`)
    .concat(report.ok ? 'doctor: ok' : 'doctor: failed')
    .join('\n')
}

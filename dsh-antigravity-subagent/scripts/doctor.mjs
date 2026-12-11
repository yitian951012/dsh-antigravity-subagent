#!/usr/bin/env node
/**
 * dsh-antigravity-subagent doctor (P1-B).
 * Read-only checks; never prints credentials; never calls `agy -p`.
 *
 * Usage: node scripts/doctor.mjs [--json]
 * Exit: 0 all checks pass; 1 any check failed; 2 usage error.
 */
import { runDoctor, formatDoctorReport } from './doctor-lib.mjs'

const args = process.argv.slice(2)
if (args.length > 0 && !args.includes('--json')) {
  console.error('usage: node scripts/doctor.mjs [--json]')
  process.exit(2)
}
const asJson = args.includes('--json')

const report = runDoctor()
if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(formatDoctorReport(report))
}

process.exit(report.ok ? 0 : 1)

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('package.json declares a DSH bundle with exact provider pin', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.name, 'dsh-antigravity-subagent')
  assert.equal(pkg.private, true)
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.match(pkg.engines?.dsh ?? '', />=0\.2\.3-alpha\.4/)
  assert.equal(pkg.dependencies?.['@deepseek-ai/dsh-subagent-acp'], '0.2.3-alpha.4')
})

test('cordis.patch.yml wires ACP provider and subagent tool', () => {
  const patch = read('cordis.patch.yml')
  assert.match(patch, /providerName:\s*antigravity/)
  assert.match(patch, /toolName:\s*subagent_antigravity/)
  assert.match(patch, /permission:\s*reject/)
  assert.match(patch, /maxDepth:\s*provider-managed/)
  assert.match(patch, /modelSelection:\s*false/)
  assert.match(patch, /customSkillDirs/)
})

test('index.js exposes a loadable Cordis plugin stub', () => {
  const index = read('index.js')
  assert.match(index, /export const name/)
  assert.match(index, /export function apply/)
})

test('skill has frontmatter and six-section body', () => {
  const skill = read('skills/antigravity-delegate/SKILL.md')
  assert.match(skill, /^---[\s\S]*name:\s*antigravity-delegate/m)
  assert.match(skill, /description:/)
  for (const heading of ['何时使用', '输入', '步骤', '输出', '停止条件', '常见错误']) {
    assert.match(skill, new RegExp(`##\\s*${heading}`))
  }
})

test('doctor script exists and is JSON-capable', () => {
  const doctor = read('scripts/doctor.mjs')
  assert.match(doctor, /--json/)
})

test('README keeps status honest', () => {
  const readme = read('README.md')
  assert.doesNotMatch(readme, /100%/)
  assert.match(readme, /not installable|未实现/i)
})

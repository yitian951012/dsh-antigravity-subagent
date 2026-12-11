import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'

test('registers antigravity_doctor tool with a JSON result', async () => {
  let registered
  const ctx = {
    effect(fn) { fn() },
    tools: {
      register(tool) {
        registered = tool
        return () => {}
      }
    }
  }

  apply(ctx, {})

  assert.ok(registered, 'doctor tool was not registered')
  assert.equal(registered.name, 'antigravity_doctor')
  assert.equal(typeof registered.execute, 'function')
  assert.equal(registered.parameters.type, 'object')

  const result = await registered.execute({ action: 'check' })
  assert.equal(typeof result.ok, 'boolean')
  assert.ok(Array.isArray(result.checks))
  assert.ok(result.checks.length > 0)

  const rendered = registered.output.render({ action: 'check' }, result)
  assert.ok(Array.isArray(rendered))
  assert.equal(rendered[0].type, 'text')
  assert.match(rendered[0].text, /checks/)
})

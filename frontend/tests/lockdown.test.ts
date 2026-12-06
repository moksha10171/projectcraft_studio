import assert from 'node:assert/strict'
import test from 'node:test'
import { BLOCKED, lockdown } from '../features/execution/lockdown'

test('blocked globals are removed from the scope and every prototype', () => {
  const base = { fetch: () => 'inherited', indexedDB: {} }
  const middle = Object.create(base)
  middle.fetch = () => 'overridden'
  const scope = Object.create(middle)
  Object.assign(scope, { WebSocket: class {}, console: 'kept' })
  Object.defineProperty(scope, 'caches', { get: () => 'cache', configurable: true })
  lockdown(scope)
  for (const name of BLOCKED) assert.equal(scope[name], undefined, name)
  assert.equal((base as Record<string, unknown>).fetch, undefined)
  assert.equal(scope.console, 'kept')
})

test('a global that cannot be removed stops the run', () => {
  const scope = Object.defineProperty({}, 'fetch', { value: () => 'stuck', configurable: false })
  assert.throws(() => lockdown(scope), /Could not isolate/)
})

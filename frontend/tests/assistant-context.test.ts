import assert from 'node:assert/strict'
import test from 'node:test'
import { CONTEXT_LIMIT, SERIAL_LINES, contextItems, withContext } from '../features/assistant/context'
import type { WiringReport } from '../features/project/types'

const wiring = (findings: WiringReport['findings']): WiringReport => ({ revision: 3, supported: true, summary: 'All 2 connections match the sketch.', findings, unresolved: [], pinUsage: [] })

test('only items that hold something are offered', () => {
  assert.deepEqual(contextItems({}), [])
  assert.deepEqual(contextItems({ file: { name: 'sketch.ino', content: '  \n' }, diagnostics: [], events: [{ timeUs: 0, pin: 'D13', value: 1 }], wiring: null }), [])
})

test('the open file, build problems, serial output and wiring check are described for the menu', () => {
  const items = contextItems({
    file: { name: 'sketch.ino', content: 'void setup() {}\nvoid loop() {}' },
    diagnostics: [{ severity: 'error', message: "'digitalwrite' was not declared", file: 'sketch.ino', line: 12 }, { severity: 'warning', message: 'unused variable' }],
    events: [{ timeUs: 1, serial: 'ready\n' }, { timeUs: 2, rx: 'go\n' }, { timeUs: 3, serial: 'led on\n' }],
    wiring: wiring([{ code: 'unpowered', severity: 'warning', message: 'The LED has no ground', terminals: [] }, { code: 'note', severity: 'info', message: 'fine', terminals: [] }]),
  })
  assert.deepEqual(items.map(i => [i.kind, i.label, i.detail]), [
    ['file', 'sketch.ino', '2 lines'],
    ['problems', 'Build Problems', '2 problems from the last build'],
    ['serial', 'Serial Output', 'Last 2 lines'],
    ['wiring', 'Wiring Check', '1 finding'],
  ])
  assert.equal(items[1].body, "error: sketch.ino:12: 'digitalwrite' was not declared\nwarning: unused variable")
  assert.equal(items[2].body, 'ready\nled on', 'typed input is left out')
  assert.equal(items[3].body, 'warning unpowered: The LED has no ground')
})

test('a clean wiring check says so and Python files are fenced as Python', () => {
  const items = contextItems({ file: { name: 'main.py', content: 'print(1)' }, wiring: wiring([]) })
  assert.equal(items[0].lang, 'python')
  assert.deepEqual([items[1].detail, items[1].body], ['No problems found', 'All 2 connections match the sketch.'])
})

test('serial output keeps only the newest lines and long bodies are trimmed', () => {
  const serial = Array.from({ length: 80 }, (_, i) => `line ${i}\n`).join('')
  const [item] = contextItems({ events: [{ timeUs: 0, serial }] })
  assert.equal(item.detail, `Last ${SERIAL_LINES} lines`)
  assert.ok(item.body.startsWith('line 30\n') && item.body.endsWith('line 79'))
  const [big] = contextItems({ file: { name: 'big.ino', content: 'x'.repeat(CONTEXT_LIMIT + 50) } })
  assert.ok(big.body.endsWith('(trimmed)') && big.body.length < CONTEXT_LIMIT + 20)
})

test('the sent message puts each item in its own fenced block after the words', () => {
  assert.equal(withContext('Why?', []), 'Why?')
  const [file] = contextItems({ file: { name: 'sketch.ino', content: 'int a;' } })
  assert.equal(withContext('Why?', [file]), 'Why?\n\n**Open file sketch.ino**\n```cpp\nint a;\n```')
  const [fenced] = contextItems({ file: { name: 'notes.md', content: '```\ncode\n```' } })
  assert.match(withContext('Look', [fenced]), /~~~~markdown\n```\ncode\n```\n~~~~$/)
})

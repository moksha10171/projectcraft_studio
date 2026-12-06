import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { UnoEngine } from '../features/execution/avr-engine'
import { PythonEngine, type PyodideLoader } from '../features/execution/python-engine'
import { transcript } from '../features/execution/serial-plot'
import type { Engine } from '../features/execution/engine'
import type { TraceEvent } from '../features/project/types'

const require = createRequire(import.meta.url)
const indexURL = path.dirname(require.resolve('pyodide/package.json'))
let shared: Promise<unknown> | undefined
const load: PyodideLoader = async () => {
  shared ||= import('pyodide').then(m => m.loadPyodide({ indexURL }))
  return (await shared) as Awaited<ReturnType<PyodideLoader>>
}

function advance(engine: Engine, seconds: number, events: TraceEvent[]) {
  for (let t = 0; t < seconds * 1e6; t += 10_000) { engine.run(10_000); events.push(...engine.drain()) }
}
const printed = (events: TraceEvent[]) => events.map(e => e.serial || '').join('')
const ordered = (events: TraceEvent[]) => events.every((e, i) => !i || e.timeUs >= events[i - 1].timeUs)

const python = (source: string) => PythonEngine.create([{ name: 'main.py', content: source }], load)

test('input() waits on the virtual clock and receives what is typed', { timeout: 120_000 }, async () => {
  const engine = await python(`
while True:
    name = input("Name? ")
    print("hello", name)
`)
  const events: TraceEvent[] = engine.drain()
  advance(engine, 1, events)
  assert.equal(printed(events), 'Name? ')
  assert.equal(engine.waitingForInput, true)
  assert.equal(engine.serial('Ada\n'), true)
  assert.equal(engine.serial('Lin\n'), true) // Typed before the playhead moved on: both arrive, in order.
  advance(engine, 1, events)
  assert.equal(printed(events), 'Name? hello Ada\nName? hello Lin\nName? ')
  assert.equal(events.filter(e => e.rx).map(e => e.rx).join(''), 'Ada\nLin\n')
  assert.ok(ordered(events))
})

test('a script still waiting at the 30 s horizon can be answered later', { timeout: 120_000 }, async () => {
  const engine = await python(`
import sys
print("got", sys.stdin.readline().strip())
`)
  const events: TraceEvent[] = engine.drain()
  advance(engine, 40, events)
  assert.match(engine.notice || '', /waiting for input/)
  engine.serial('late\n')
  advance(engine, 1, events)
  assert.equal(printed(events), 'got late\n')
  assert.match(engine.notice || '', /finished/)
  assert.ok(ordered(events))
})

test('activity beyond the old horizon appears once an input extends the run, in time order', { timeout: 120_000 }, async () => {
  const engine = await python(`
import time
for n in range(1000):
    print(n)
    time.sleep(1)
`)
  const events: TraceEvent[] = engine.drain()
  advance(engine, 35, events)
  assert.ok(printed(events).endsWith('\n30\n') || printed(events).endsWith('\n29\n'))
  engine.input(17, false)
  advance(engine, 2, events)
  const numbers = printed(events).trim().split('\n').map(Number)
  assert.deepEqual(numbers, numbers.map((_, i) => i), 'no line is lost or repeated')
  assert.ok(numbers.at(-1)! >= 36)
  assert.ok(ordered(events))
})

const echo = process.env.PROJECTCRAFT_ECHO_HEX_FIXTURE
test('a compiled sketch reads typed lines from Serial', { skip: !echo }, () => {
  const engine = new UnoEngine(fs.readFileSync(echo!, 'utf8'))
  const events: TraceEvent[] = []
  assert.equal(engine.serial('early\n'), true) // Before Serial.begin(): held until the sketch is listening.
  advance(engine, 0.5, events)
  engine.serial('Ada\n')
  engine.serial('Grace Hopper\n')
  advance(engine, 2, events)
  assert.equal(printed(events).replace(/\r/g, ''), 'ready\nhello early\nhello Ada\nhello Grace Hopper\n')
  assert.equal(engine.serial('x'.repeat(2000)), false, 'a line the sketch cannot hold is refused, not truncated')
})

test('the transcript keeps typed text apart from program output', () => {
  assert.deepEqual(transcript([{ timeUs: 1, serial: 'Na' }, { timeUs: 2, serial: 'me? ' }, { timeUs: 3, pin: 'D13', value: 1 }, { timeUs: 4, rx: 'Ada\n' }, { timeUs: 5, serial: 'ok' }]),
    [{ typed: false, text: 'Name? ' }, { typed: true, text: 'Ada\n' }, { typed: false, text: 'ok' }])
})

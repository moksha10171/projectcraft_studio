import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArguments } from '../cli/projectcraft'
import { loadProject, runProject, UsageError, type BackendResult, type Dependencies, type RunOptions } from '../cli/runner'
import { runPythonConfined } from '../cli/sandbox'
import type { ProjectContent } from '../features/project/types'
import { twiProgram } from './twi-firmware'

const OPTIONS: RunOptions = { seconds: 2, challenges: [], expectSerial: [], press: [], pots: {} }

/** Intel HEX for words placed from address 0. */
function hex(words: number[]): string {
  const bytes = words.flatMap(w => [w & 0xff, w >> 8])
  const record = [bytes.length, 0, 0, 0, ...bytes]
  const checksum = (0x100 - (record.reduce((a, b) => a + b, 0) & 0xff)) & 0xff
  return `:${[...record, checksum].map(b => b.toString(16).padStart(2, '0').toUpperCase()).join('')}\n:00000001FF\n`
}
// sbi DDRB,5; loop: sbi PORTB,5; cbi PORTB,5; rjmp loop. Toggles D13 (PB5) as fast as the CPU allows.
const TOGGLE_D13 = hex([0x9a25, 0x9a2d, 0x982d, 0xcffd])

function project(boardId: ProjectContent['boardId'], files: { name: string; content: string }[]): ProjectContent {
  return { name: 'Test', boardId, coreVersion: null, files: files.map(f => ({ ...f, type: 'code' as const })), circuit: { parts: [], nets: [] }, dependencies: [], notes: '' }
}
function backend(content: ProjectContent, build: Partial<BackendResult['build']> = {}): Dependencies['backendChecks'] {
  return async () => ({
    project: content,
    build: { status: 'passed', valid: true, output: '', diagnostics: [], engine: content.boardId === 'pi4' ? 'python-ast' : 'arduino-cli', ...build },
    wiring: { revision: 0, supported: content.boardId !== 'pi4', summary: 'No wiring issues found. Static analysis.', findings: [], unresolved: [], pinUsage: [] },
  })
}
const python: Dependencies['runPython'] = request => runPythonConfined(request)

test('arguments: options, repeats and mistakes', () => {
  assert.equal(parseArguments([]), 'help')
  const parsed = parseArguments(['run', 'blink.json', '--seconds', '3', '--challenge', 'uno-faster', '--expect-serial', 'a', '--expect-serial', 'b', '--pot', 'pot1=0.25', '--json'])
  assert.ok(parsed !== 'help')
  assert.deepEqual([parsed.target, parsed.seconds, parsed.challenges, parsed.expectSerial, parsed.pots, parsed.json], ['blink.json', 3, ['uno-faster'], ['a', 'b'], { pot1: 0.25 }, true])
  assert.throws(() => parseArguments(['build', 'x']), UsageError)
  assert.throws(() => parseArguments(['run']), /Name a bundle/)
  assert.throws(() => parseArguments(['run', 'x', '--seconds']), /needs a value/)
  assert.throws(() => parseArguments(['run', 'x', '--board', 'esp32']), /--board/)
  assert.throws(() => parseArguments(['run', 'x', '--pot', 'pot1']), /--pot takes/)
  assert.throws(() => parseArguments(['run', 'x', '--frob']), /Unknown option/)
})

test('a folder becomes a bundle, with the board taken from its files', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'projectcraft-cli-'))
  try {
    await writeFile(path.join(folder, 'main.py'), 'print(1)\n')
    await writeFile(path.join(folder, 'notes.txt'), 'ignored')
    const bundle = await loadProject(folder) as { project: ProjectContent }
    assert.equal(bundle.project.boardId, 'pi4')
    assert.deepEqual(bundle.project.files.map(f => f.name), ['main.py'])
    assert.equal(((await loadProject(folder, 'uno')) as { project: ProjectContent }).project.boardId, 'uno')
    await assert.rejects(loadProject(path.join(folder, 'missing')), /does not exist/)
  } finally { await rm(folder, { recursive: true, force: true }) }
})

test('Uno: the firmware from the build runs on the emulator and its pins are recorded', async () => {
  const report = await runProject({}, { ...OPTIONS, seconds: 0.01 }, { backendChecks: backend(project('uno', [{ name: 'sketch.ino', content: '' }]), { artifact: { content: TOGGLE_D13 } }), runPython: python })
  assert.equal(report.status, 'passed')
  assert.ok(report.events.some(e => e.pin === 'D13' && e.value === 1))
  assert.ok(report.events.some(e => e.pin === 'D13' && e.value === 0))
})

test('Pi: a challenge and expected output are checked against what the script did', { timeout: 120_000 }, async () => {
  const script = 'import RPi.GPIO as GPIO\nimport time\nGPIO.setmode(GPIO.BCM)\nGPIO.setup(17, GPIO.OUT)\nprint("ready")\nwhile True:\n    GPIO.output(17, 1); time.sleep(0.1)\n    GPIO.output(17, 0); time.sleep(0.1)\n'
  const deps = { backendChecks: backend(project('pi4', [{ name: 'main.py', content: script }])), runPython: python }
  const passed = await runProject({}, { ...OPTIONS, challenges: ['pi-faster'], expectSerial: ['ready'] }, deps)
  assert.equal(passed.status, 'passed', JSON.stringify(passed.checks))
  assert.equal(passed.serial, 'ready\n')
  const gpio = passed.pins.find(pin => pin.pin === 'GPIO17')!
  assert.equal(Math.round(gpio.frequencyHz!), 5)
  assert.equal(Math.round(gpio.dutyPercent!), 50)
  const failed = await runProject({}, { ...OPTIONS, expectSerial: ['done'], challenges: ['uno-faster'] }, deps)
  assert.equal(failed.status, 'failed')
  assert.deepEqual(failed.checks.filter(c => c.status === 'failed').map(c => c.name), ['Serial', 'Challenge uno-faster'])
})

test('Pi: a script that raises fails the run', { timeout: 120_000 }, async () => {
  const report = await runProject({}, OPTIONS, { backendChecks: backend(project('pi4', [{ name: 'main.py', content: 'undefined_name()\n' }])), runPython: python })
  assert.equal(report.status, 'failed')
  assert.match(report.checks.find(c => c.name === 'Simulation')!.summary, /NameError/)
})

test('a failed build skips the simulation and its checks, and an unavailable compiler is not a pass', async () => {
  const failed = await runProject({}, { ...OPTIONS, challenges: ['uno-faster'] }, {
    backendChecks: backend(project('uno', [{ name: 'sketch.ino', content: '' }]), { status: 'failed', valid: false, diagnostics: [{ severity: 'error', message: 'Servo.h: No such file or directory', file: 'sketch.ino', line: 1, fix: { summary: 'Install it.', command: 'arduino-cli lib install "Servo"' } }] }),
    runPython: python,
  })
  assert.equal(failed.status, 'failed')
  assert.ok(failed.checks[0].details.includes('  Run: arduino-cli lib install "Servo"'))
  assert.deepEqual(failed.checks.slice(2).map(c => c.status), ['skipped', 'skipped'])
  const unavailable = await runProject({}, OPTIONS, { backendChecks: backend(project('uno', [{ name: 'sketch.ino', content: '' }]), { status: 'unavailable', valid: false, output: 'Arduino CLI is not installed.' }), runPython: python })
  assert.equal(unavailable.status, 'unavailable')
})

test('usage problems are reported before anything runs', async () => {
  const deps = { backendChecks: backend(project('pi4', [{ name: 'main.py', content: '' }])), runPython: python }
  await assert.rejects(runProject({}, { ...OPTIONS, challenges: ['nope'] }, deps), /Unknown challenge/)
  await assert.rejects(runProject({}, { ...OPTIONS, seconds: 31 }, deps), /at most 30/)
  await assert.rejects(runProject({}, { ...OPTIONS, press: ['b1'] }, deps), /no button/)
})

test('the confined Python process cannot reach Node, the Pyodide API, files or the network', { timeout: 120_000 }, async () => {
  const probe = `
def attempt(label, action):
    try:
        action()
        print(label, 'reachable')
    except BaseException:
        print(label, 'blocked')
import js
attempt('function', lambda: js.constructor.constructor('return process')())
attempt('pyodide_js', lambda: __import__('pyodide_js'))
attempt('run_js', lambda: __import__('pyodide.code', fromlist=['run_js']).run_js('1'))
attempt('fetch', lambda: __import__('pyodide.http', fromlist=['open_url']).open_url('https://example.com'))
attempt('socket', lambda: __import__('socket').create_connection(('127.0.0.1', 9), 1))
attempt('host file', lambda: open('${path.resolve('package.json').replace(/\\/g, '/')}').read())
attempt('environment', lambda: [k for k in __import__('os').environ if 'TOKEN' in k or 'KEY' in k][0])
`
  const result = await runPythonConfined({ files: [{ name: 'main.py', content: probe }], seconds: 1, inputs: {} })
  assert.ok(!('failure' in result), JSON.stringify(result))
  const lines = result.events.map(e => e.serial || '').join('').trim().split('\n')
  assert.equal(lines.length, 7, lines.join('\n'))
  for (const line of lines) assert.match(line, / blocked$/)
})


test('the report shows what I2C displays in the circuit showed, and --expect-lcd checks an LCD', async () => {
  const content = project('uno', [{ name: 'sketch.ino', content: 'void setup(){}\nvoid loop(){}\n' }])
  const bus = (id: string) => [
    { id: `${id}-sda`, label: '', terminals: ['board:A4', `${id}:SDA`] }, { id: `${id}-scl`, label: '', terminals: ['board:A5', `${id}:SCL`] },
    { id: `${id}-v`, label: '', terminals: ['board:5V', `${id}:VCC`] }, { id: `${id}-g`, label: '', terminals: ['board:GND', `${id}:GND`] },
  ]
  content.circuit = { parts: [{ id: 'oled1', kind: 'oled', label: 'OLED', value: '', x: 0, y: 0 }], nets: bus('oled1') }
  const oled = await runProject({}, OPTIONS, { backendChecks: backend(content, { artifact: { content: twiProgram(0x3c, [0x80, 0xaf, 0x40, 0xff]) } }), runPython: python })
  assert.equal(oled.status, 'passed')
  assert.deepEqual(oled.displays.map(d => [d.id, d.summary, d.problem]), [['oled1', '128x64 OLED at 0x3c, display on', null]])
  assert.ok(oled.displays[0].lines.some(line => line.trim()), 'the lit column shows')

  content.circuit = { parts: [{ id: 'lcd1', kind: 'lcd', label: 'LCD', value: '', x: 0, y: 0 }, { id: 'lcd2', kind: 'lcd', label: 'Spare LCD', value: '0x3F', x: 0, y: 0 }], nets: bus('lcd1') }
  const lcd = await runProject({}, { ...OPTIONS, expectLcd: ['Hello'] }, { backendChecks: backend(content, { artifact: { content: twiProgram(0x27, [0x08]) } }), runPython: python })
  assert.equal(lcd.status, 'failed')
  const check = lcd.checks.find(c => c.name === 'LCD')!
  assert.equal(check.summary, 'Did not show "Hello"')
  assert.deepEqual(check.details, ['lcd1: blank', 'lcd2: Connect SDA to A4, SCL to A5, VCC to 5V, GND to GND'])
  assert.deepEqual(lcd.displays[0], { id: 'lcd1', label: 'LCD', summary: '16x2 LCD at 0x27, display off, backlight on', lines: [], problem: null })

  content.circuit = { parts: [], nets: [] }
  const none = await runProject({}, { ...OPTIONS, expectLcd: ['Hello'] }, { backendChecks: backend(content, { artifact: { content: TOGGLE_D13 } }), runPython: python })
  assert.equal(none.checks.find(c => c.name === 'LCD')?.summary, 'The circuit has no LCD to show "Hello"')
})

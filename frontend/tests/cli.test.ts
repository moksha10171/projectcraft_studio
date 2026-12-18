import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { batchRuns, exitStatus, parseArguments, parseBatchArguments } from '../cli/projectcraft'
import { parseList, splitLine } from '../cli/batch'
import { fenced, formatBatchMarkdown, formatMarkdown, inline } from '../cli/markdown'
import { loadProject, runProject, UsageError, type BackendResult, type Dependencies, type RunOptions } from '../cli/runner'
import { runPythonConfined } from '../cli/sandbox'
import type { ProjectContent } from '../features/project/types'
import { twiProgram } from './twi-firmware'
import { busSensorSpecs } from '../features/circuit/graph'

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
  assert.ok(report.performance && report.performance.speed > 0 && report.performance.memoryMb > 0, JSON.stringify(report.performance))
})

test('speed and memory budgets: --min-speed and --max-memory', async () => {
  const deps = { backendChecks: backend(project('uno', [{ name: 'sketch.ino', content: '' }]), { artifact: { content: TOGGLE_D13 } }), runPython: python }
  const within = await runProject({}, { ...OPTIONS, seconds: 0.01, minSpeed: 0.001, maxMemoryMb: 1_000_000 }, deps)
  assert.equal(within.status, 'passed', JSON.stringify(within.checks))
  assert.match(within.checks.find(c => c.name === 'Speed')!.summary, /^Ran at [\d.]+x real time \(budget: at least 0\.001x\)$/)
  assert.match(within.checks.find(c => c.name === 'Memory')!.summary, /^Used \d+ MB \(budget: at most 1000000 MB\)$/)
  const over = await runProject({}, { ...OPTIONS, seconds: 0.01, minSpeed: 1e12, maxMemoryMb: 1 }, deps)
  assert.deepEqual(over.checks.filter(c => c.status === 'failed').map(c => c.name), ['Speed', 'Memory'])
  const notBuilt = await runProject({}, { ...OPTIONS, minSpeed: 1, maxMemoryMb: 100 }, { ...deps, backendChecks: backend(project('uno', [{ name: 'sketch.ino', content: '' }]), { status: 'unavailable', valid: false, output: 'Arduino CLI is not installed.' }) })
  assert.equal(notBuilt.performance, null)
  assert.deepEqual(notBuilt.checks.slice(-2).map(c => [c.name, c.status]), [['Speed', 'skipped'], ['Memory', 'skipped']])
  await assert.rejects(runProject({}, { ...OPTIONS, minSpeed: 0 }, deps), /--min-speed must be a positive number/)
  await assert.rejects(runProject({}, { ...OPTIONS, maxMemoryMb: Number.NaN }, deps), /--max-memory must be a positive number/)
  const parsed = parseArguments(['run', 'x', '--min-speed', '2.5', '--max-memory', '300'])
  assert.ok(parsed !== 'help')
  assert.deepEqual([parsed.minSpeed, parsed.maxMemoryMb], [2.5, 300])
})

test('--sensor sets a sensor reading and is checked against the circuit', async () => {
  const parsed = parseArguments(['run', 'x', '--sensor', 'ldr=50', '--sensor', 'ntc=31.5'])
  assert.ok(parsed !== 'help')
  assert.deepEqual(parsed.sensors, { ldr: 50, ntc: 31.5 })
  assert.throws(() => parseArguments(['run', 'x', '--sensor', 'ldr']), /--sensor takes/)
  const content = project('uno', [{ name: 'sketch.ino', content: '' }])
  content.circuit = { parts: [{ id: 'ldr', kind: 'light', label: 'Light Sensor', x: 0, y: 0, value: '500 lux' }], nets: [
    { id: 'v', label: '', terminals: ['board:5V', 'ldr:VCC'] }, { id: 'g', label: '', terminals: ['board:GND', 'ldr:GND'] }, { id: 'a', label: '', terminals: ['board:A0', 'ldr:AO'] }] }
  const deps = { backendChecks: backend(content, { artifact: { content: TOGGLE_D13 } }), runPython: python }
  const report = await runProject({}, { ...OPTIONS, seconds: 0.01, sensors: { ldr: 10 } }, deps)
  assert.ok(report.events.some(e => e.pin === 'A0' && e.volts === 4.167), 'the reading reaches A0')
  await assert.rejects(runProject({}, { ...OPTIONS, sensors: { ldr: 1e6 } }, deps), /--sensor ldr must be between 0.1 and 100000 lux/)
  await assert.rejects(runProject({}, { ...OPTIONS, sensors: { pot1: 1 } }, deps), /no light, temperature, motion, distance, gas, flame, sound, soil moisture, rain, DHT, BME280 or MPU-6050 sensor with that id/)
})

test('--sensor <part>:humidity sets a DHT sensor\'s second reading, and only a DHT takes one', async () => {
  const parsed = parseArguments(['run', 'x', '--sensor', 'air=-12.3', '--sensor', 'air:humidity=72.5'])
  assert.ok(parsed !== 'help')
  assert.deepEqual(parsed.sensors, { air: -12.3, 'air:humidity': 72.5 })
  const content = project('uno', [{ name: 'sketch.ino', content: '' }])
  content.circuit = { parts: [{ id: 'air', kind: 'dht22', label: 'DHT22 Sensor', x: 0, y: 0, value: '24 °C, 40 %' }, { id: 'ldr', kind: 'light', label: 'Light Sensor', x: 0, y: 0, value: '' }], nets: [
    { id: 'v', label: '', terminals: ['board:5V', 'air:VCC'] }, { id: 'g', label: '', terminals: ['board:GND', 'air:GND'] }, { id: 'd', label: '', terminals: ['board:D2', 'air:SDA'] }] }
  const deps = { backendChecks: backend(content, { artifact: { content: TOGGLE_D13 } }), runPython: python }
  const report = await runProject({}, { ...OPTIONS, seconds: 0.01, sensors: { air: -12.3, 'air:humidity': 72.5 } }, deps)
  assert.equal(report.status, 'passed')
  await assert.rejects(runProject({}, { ...OPTIONS, sensors: { 'air:humidity': 101 } }, deps), /--sensor air:humidity must be between 0 and 100 %/)
  await assert.rejects(runProject({}, { ...OPTIONS, sensors: { air: -41 } }, deps), /--sensor air must be between -40 and 80/)
  await assert.rejects(runProject({}, { ...OPTIONS, sensors: { 'ldr:humidity': 50 } }, deps), /only a DHT11, DHT22, BME280 or MPU-6050 takes a second reading/)
})

test('--sensor sets each reading of a BME280 and an MPU-6050 by its quantity', async () => {
  const content = project('uno', [{ name: 'sketch.ino', content: '' }])
  const bus = (id: string) => [
    { id: `${id}a`, label: '', terminals: ['board:A4', `${id}:SDA`] }, { id: `${id}b`, label: '', terminals: ['board:A5', `${id}:SCL`] },
    { id: `${id}v`, label: '', terminals: ['board:5V', `${id}:VCC`] }, { id: `${id}g`, label: '', terminals: ['board:GND', `${id}:GND`] }]
  content.circuit = { parts: [{ id: 'env', kind: 'bme280', label: 'BME280 Sensor', x: 0, y: 0, value: '0x76' }, { id: 'imu', kind: 'mpu6050', label: 'MPU-6050 Sensor', x: 0, y: 0, value: '0x68' }], nets: [...bus('env'), ...bus('imu')] }
  const deps = { backendChecks: backend(content, { artifact: { content: TOGGLE_D13 } }), runPython: python }
  const report = await runProject({}, { ...OPTIONS, seconds: 0.01, sensors: { env: 30, 'env:humidity': 65, 'env:pressure': 990, imu: -20, 'imu:roll': 45 } }, deps)
  assert.equal(report.status, 'passed')
  await assert.rejects(runProject({}, { ...OPTIONS, sensors: { 'env:pressure': 200 } }, deps), /--sensor env:pressure must be between 300 and 1100 hPa/)
  await assert.rejects(runProject({}, { ...OPTIONS, sensors: { 'imu:humidity': 50 } }, deps), /the MPU-6050 takes <part>, <part>:roll/)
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
  assert.ok(passed.performance && passed.performance.speed > 0 && passed.performance.memoryMb > 0 && passed.performance.startMs! > 0, JSON.stringify(passed.performance))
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
  const shown = await runProject({}, { ...OPTIONS, expectDisplay: ['oled1', 'lcd9', 'led1'] }, { backendChecks: backend(content, { artifact: { content: twiProgram(0x3c, [0x80, 0xaf, 0x40, 0xff]) } }), runPython: python })
  assert.deepEqual(shown.checks.filter(c => c.name === 'Display').map(c => [c.status, c.summary]), [
    ['passed', 'oled1 showed something at the end of the run'], ['failed', 'The circuit has no display called lcd9'], ['failed', 'The circuit has no display called led1']])
  const dark = await runProject({}, { ...OPTIONS, expectDisplay: ['oled1'] }, { backendChecks: backend(content, { artifact: { content: twiProgram(0x3c, [0x80, 0xaf]) } }), runPython: python })
  assert.deepEqual(dark.checks.filter(c => c.name === 'Display').map(c => [c.status, c.details]), [['failed', ['128x64 OLED at 0x3c, display on']]])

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

test('a folder with a Wokwi diagram.json brings its board and circuit', async () => {
  const bundle = await loadProject(path.resolve(import.meta.dirname, '..', '..', 'examples', 'arduino-lcd-hello')) as { project: ProjectContent }
  assert.equal(bundle.project.boardId, 'uno')
  assert.deepEqual(bundle.project.circuit.parts.map(p => [p.id, p.kind, p.value]), [['lcd1', 'lcd', '0x27']])
  assert.deepEqual(bundle.project.circuit.nets.map(n => [...n.terminals].sort()), [['board:GND', 'lcd1:GND'], ['board:5V', 'lcd1:VCC'], ['board:A4', 'lcd1:SDA'], ['board:A5', 'lcd1:SCL']])
  assert.equal(bundle.project.notes, '')
  const dir = await mkdtemp(path.join(os.tmpdir(), 'projectcraft-wokwi-'))
  try {
    await writeFile(path.join(dir, 'sketch.ino'), 'void setup(){}\nvoid loop(){}\n')
    await writeFile(path.join(dir, 'diagram.json'), JSON.stringify({ parts: [{ type: 'wokwi-arduino-mega', id: 'mega' }, { type: 'wokwi-ir-receiver', id: 'ir1' }], connections: [] }))
    const mega = await loadProject(dir) as { project: ProjectContent }
    assert.equal(mega.project.boardId, 'mega')
    assert.equal(mega.project.notes, 'Not imported from diagram.json: ir1 (wokwi-ir-receiver).')
    await assert.rejects(loadProject(dir, 'uno'), /--board uno does not match the mega board/)
    await writeFile(path.join(dir, 'diagram.json'), '{ broken')
    await assert.rejects(loadProject(dir), /diagram\.json: not valid JSON/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('batch: a project list is split like a shell would, without running one', () => {
  assert.deepEqual(splitLine('examples/blink --expect-serial "hello world" --pot \'pot1=0.5\''), ['examples/blink', '--expect-serial', 'hello world', '--pot', 'pot1=0.5'])
  assert.deepEqual(splitLine('a "say \\"hi\\"" $(rm -rf /) `x` ""'), ['a', 'say "hi"', '$(rm', '-rf', '/)', '`x`', ''])
  assert.throws(() => splitLine('a "open'), UsageError)
  assert.deepEqual(parseList('# Projects\n\nexamples/blink --seconds 2\n  examples/pi  \n'), [{ line: 3, args: ['examples/blink', '--seconds', '2'] }, { line: 4, args: ['examples/pi'] }])
  const runs = batchRuns('examples/blink --seconds 2\nexamples/dimmer --pot pot1\nexamples/x --json\n')
  assert.ok('args' in runs[0] && runs[0].args.seconds === 2)
  assert.ok('error' in runs[1] && runs[1].error.startsWith('line 2: --pot takes'))
  assert.ok('error' in runs[2] && runs[2].target === 'examples/x' && /go on the batch command/.test(runs[2].error))
  assert.deepEqual(parseBatchArguments(['list.txt', '--summary', 'out.md']), { list: 'list.txt', summary: 'out.md', json: false })
  assert.throws(() => parseBatchArguments(['list.txt', '--seconds', '3']), /put run options on each project's line/)
  assert.throws(() => parseBatchArguments([]), UsageError)
  assert.deepEqual([exitStatus(['passed', 'passed']), exitStatus(['passed', 'error']), exitStatus(['unavailable', 'failed'])], [0, 2, 1])
})

test('summary: the Markdown report escapes what the project wrote', async () => {
  assert.equal(inline('<img src=x> | *bold* [link](y)\nnext'), '&lt;img src=x&gt; \\| \\*bold\\* \\[link\\](y) next')
  assert.equal(fenced('a ``` b'), '````text\na ``` b\n````')
  const content = project('uno', [{ name: 'sketch.ino', content: '' }])
  content.name = 'Blink | <b>'
  const report = await runProject({}, { ...OPTIONS, seconds: 0.01, expectSerial: ['never'] }, { backendChecks: backend(content, { artifact: { content: TOGGLE_D13 } }), runPython: python })
  const markdown = formatMarkdown(report, 'examples/blink')
  assert.match(markdown, /^### Blink \\\| &lt;b&gt; \(uno\): failed\n/)
  assert.match(markdown, /\| Build \| Passed \| Compiled with arduino-cli \|/)
  assert.match(markdown, /\| D13 \| [\d.]+ MHz \| [\d.]+ % \| \d+ \|/)
  assert.ok(!markdown.includes('<b>'))
  const batch = formatBatchMarkdown([{ target: 'examples/blink', status: 'failed', name: report.project.name }, { target: 'a|b', status: 'error', message: 'a|b does not exist' }])
  assert.match(batch, /2 projects: 0 passed, 1 failed, 1 could not run\./)
  assert.match(batch, /\| `a\\\|b` \| Could not run: a\\\|b does not exist \| - \| - \|/)
  const timed = formatBatchMarkdown([{ target: 'examples/blink', status: 'passed', performance: { wallMs: 80, speed: 25, memoryMb: 90 } }])
  assert.match(timed, /\| Project \| Result \| Speed \| Memory \|/)
  assert.match(timed, /\| `examples\/blink` \| Passed \| 25x \| 90 MB \|/)
  assert.match(markdown, /\*\*Performance\*\*: simulated in [\d.]+ m?s \([\d.]+x real time\), \d+ MB/)
})

test('the BME280 and MPU-6050 examples load with their sensors wired on the bus', async () => {
  const root = path.resolve(import.meta.dirname, '../../examples')
  const bme = await loadProject(path.join(root, 'arduino-bme280/arduino-bme280.projectcraft.json')) as { project: ProjectContent }
  assert.deepEqual(busSensorSpecs(bme.project.circuit, bme.project.boardId, {}), [{ id: 'env', kind: 'bme280', address: 0x76, readings: [24, 40, 1013] }])
  const mpu = await loadProject(path.join(root, 'arduino-mpu6050')) as { project: ProjectContent }
  assert.equal(mpu.project.boardId, 'uno')
  assert.deepEqual(busSensorSpecs(mpu.project.circuit, mpu.project.boardId, {}), [{ id: 'imu', kind: 'mpu6050', address: 0x68, readings: [0, 0] }])
})

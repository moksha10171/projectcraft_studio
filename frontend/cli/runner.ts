/**
 * The command-line runner: build, wiring-check, simulate and check a project without a browser, for CI and scripts.
 * Results come from the same code Studio uses: the backend's build and wiring check, the AVR8js Uno emulator,
 * the Pyodide Raspberry Pi simulation (confined, see sandbox.ts) and the Challenges checks.
 */
import { spawn } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Circuit, Diagnostic, ProjectContent, TraceEvent, WiringReport } from '../features/project/types'
import { UnoEngine } from '../features/execution/avr-engine'
import { runBatch } from '../features/execution/batch'
import { analogInputs, busSensorSpecs, climates, digitalInputs, displaySpecs, displayWiring, drivenPins, encoders, rangers } from '../features/circuit/graph'
import { HUMIDITY, isClimate, isSensor, SENSORS } from '../features/circuit/sensors'
import { BUS_SENSORS, isBusSensor } from '../features/circuit/bus-sensors'
import { createBusSensor } from '../features/execution/i2c-sensors'
import { createDisplay, displayLines, displaySummary } from '../features/execution/i2c'
import { CHALLENGES } from '../features/lessons/challenges'
import { fromWokwiDiagram } from '../features/project/wokwi'
import { channelsOf, comparePins, measure, type Measurement } from '../features/execution/signal-analysis'
import type { PythonRequest, PythonResult } from './python-child'

export type Status = 'passed' | 'failed' | 'skipped' | 'unavailable'
export interface Check { name: string; status: Status; summary: string; details: string[] }
export interface Report {
  project: { name: string; boardId: ProjectContent['boardId'] }
  status: 'passed' | 'failed' | 'unavailable'
  checks: Check[]
  serial: string
  simulatedUs: number
  /** Timing of every digital pin that changed: frequency, period and duty, as Studio's Signals view measures them. */
  pins: Measurement[]
  /** What each I2C display in the circuit showed at the end of the run (Uno only). */
  displays: DisplayReport[]
  /** How fast the simulation ran and the memory of the process that ran it; null when it did not run. */
  performance: RunPerformance | null
  events: TraceEvent[]
}
export interface RunPerformance {
  /** Real time spent simulating (on the Pi, running the script; Pyodide's start-up is startMs). */
  wallMs: number
  /** Pi only: time to start Pyodide before the script could run. */
  startMs?: number
  /** Simulated seconds per real second: 1 is real time, which Studio needs to animate a run live. */
  speed: number
  /** Resident memory of the process that simulated: this one for the Uno, the confined child for the Pi. */
  memoryMb: number
}
export interface DisplayReport { id: string; label: string; summary: string; lines: string[]; problem: string | null }
export interface RunOptions {
  seconds: number
  /** Challenge ids (see features/lessons/challenges.ts) the run must complete. */
  challenges: string[]
  /** Text the program must print on Serial (or stdout on the Pi). */
  expectSerial: string[]
  /** Text an LCD in the circuit must show at the end of the run. */
  expectLcd?: string[]
  /** Display parts (LCD or OLED) that must be on and show something at the end of the run. */
  expectDisplay?: string[]
  /** Push-buttons, by part id, held down for the whole run. */
  press: string[]
  /** Potentiometer positions, by part id, from 0 to 1. */
  pots: Record<string, number>
  /** Sensor readings, by part id: lux for a light sensor, °C for a temperature sensor, 1 or 0 for a motion sensor. */
  sensors?: Record<string, number>
  /** Fail unless the simulation ran at least this many simulated seconds per real second. */
  minSpeed?: number
  /** Fail if the simulating process used more than this many megabytes. */
  maxMemoryMb?: number
}
export interface BuildResult { status: string; valid: boolean; output: string; diagnostics: Diagnostic[]; engine?: string; artifact?: { content: string } }
export interface BackendResult { project: ProjectContent; build: BuildResult; wiring: WiringReport & { supported?: boolean } }
export interface Dependencies {
  backendChecks(bundle: unknown): Promise<BackendResult>
  runPython(request: PythonRequest): Promise<PythonResult>
}

export class UsageError extends Error {}

export const SIMULATED_BOARDS = new Set<ProjectContent['boardId']>(['uno', 'pi4'])
export const MAX_SECONDS: Record<string, number> = { uno: 60, pi4: 30 }
const SOURCE_FILES = /\.(ino|h|hpp|c|cpp|S|py|md)$/
// Terminals of each Arduino board, as backend/app/domain/project.py BOARDS lists them; used to import a Wokwi diagram.json.
const range = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i}`)
const ARDUINO_PINS = { uno: [...range('D', 14), ...range('A', 6), '5V', '3V3', 'GND'], nano: [...range('D', 14), ...range('A', 8), '5V', '3V3', 'GND'], mega: [...range('D', 54), ...range('A', 16), '5V', '3V3', 'GND'] }

/** Reads a bundle exported by Studio, or makes one from a folder of source files (`examples/arduino-led-blink`). */
export async function loadProject(target: string, board?: string): Promise<unknown> {
  const info = await stat(target).catch(() => { throw new UsageError(`${target} does not exist`) })
  if (info.isFile()) {
    if (board) throw new UsageError('--board applies to a folder; a bundle names its own board')
    try { return JSON.parse(await readFile(target, 'utf8')) } catch { throw new UsageError(`${target} is not a JSON bundle exported by ProjectCraft Studio`) }
  }
  const names = (await readdir(target, { withFileTypes: true })).filter(e => e.isFile() && SOURCE_FILES.test(e.name)).map(e => e.name).sort()
  if (!names.length) throw new UsageError(`${target} has no .ino or .py files`)
  if (names.length > 50) throw new UsageError(`${target} has more than 50 source files`)
  const files = await Promise.all(names.map(async name => ({ name, content: await readFile(path.join(target, name), 'utf8') })))
  const name = path.basename(path.resolve(target))
  // A Wokwi diagram.json beside the sketch brings its board and circuit, as Studio's Import does.
  const diagramPath = path.join(target, 'diagram.json')
  if (await stat(diagramPath).then(info => info.isFile(), () => false)) {
    let imported
    try { imported = fromWokwiDiagram(JSON.parse(await readFile(diagramPath, 'utf8')), ARDUINO_PINS) } catch (error) {
      throw new UsageError(`${diagramPath}: ${error instanceof SyntaxError ? 'not valid JSON' : error instanceof Error ? error.message : String(error)}`)
    }
    if (board && board !== imported.boardId) throw new UsageError(`--board ${board} does not match the ${imported.boardId} board in ${diagramPath}`)
    const notes = imported.skipped.length ? `Not imported from diagram.json: ${imported.skipped.join(', ')}.` : ''
    return { format: 'projectcraft-experiment', schemaVersion: 1, project: { name, boardId: imported.boardId, files, circuit: imported.circuit, notes } }
  }
  const boardId = board ?? (names.some(n => n.endsWith('.ino')) ? 'uno' : names.some(n => n.endsWith('.py')) ? 'pi4' : 'uno')
  return { format: 'projectcraft-experiment', schemaVersion: 1, project: { name, boardId, files } }
}

function diagnosticLines(diagnostics: Diagnostic[]): string[] {
  return diagnostics.flatMap(d => [
    `${d.file ? `${d.file}${d.line ? `:${d.line}` : ''}${d.column ? `:${d.column}` : ''}: ` : ''}${d.severity}: ${d.message.split('\n')[0]}`,
    ...(d.fix ? [`  ${d.fix.summary}`, ...(d.fix.command ? [`  Run: ${d.fix.command}`] : [])] : []),
  ])
}

function buildCheck(build: BuildResult): Check {
  if (build.status === 'passed') return { name: 'Build', status: 'passed', summary: build.engine === 'python-ast' ? 'Python syntax is valid (imports and GPIO calls are checked when it runs)' : `Compiled with ${build.engine || 'the toolchain'}`, details: diagnosticLines(build.diagnostics.filter(d => d.severity === 'warning')) }
  if (build.status === 'unavailable') return { name: 'Build', status: 'unavailable', summary: build.output.split('\n')[0] || 'The toolchain is not installed', details: [] }
  return { name: 'Build', status: 'failed', summary: `${build.diagnostics.filter(d => d.severity === 'error').length || 1} error(s)`, details: diagnosticLines(build.diagnostics) }
}

function wiringCheck(wiring: BackendResult['wiring']): Check {
  if (wiring.supported === false) return { name: 'Wiring', status: 'skipped', summary: wiring.summary, details: [] }
  const errors = wiring.findings.filter(f => f.severity === 'error'), warnings = wiring.findings.filter(f => f.severity === 'warning')
  const details = [...errors, ...warnings].map(f => `${f.file ? `${f.file}:${f.line}: ` : ''}${f.severity}: ${f.message}`)
  return { name: 'Wiring', status: errors.length ? 'failed' : 'passed', summary: wiring.summary.split('. ')[0], details }
}

interface Simulation { check: Check; events: TraceEvent[]; durationUs: number; displays: DisplayReport[]; performance: RunPerformance | null }

const megabytes = (bytes: number) => Math.round(bytes / 1048576)
function performanceOf(durationUs: number, wallMs: number, memoryMb: number, startMs?: number): RunPerformance {
  const cost: RunPerformance = { wallMs: Math.round(wallMs * 10) / 10, speed: Math.round(durationUs / Math.max(wallMs, 0.001) / 100) / 10, memoryMb }
  if (startMs !== undefined) cost.startMs = Math.round(startMs)
  return cost
}

async function simulate(project: ProjectContent, build: BuildResult, options: RunOptions, deps: Dependencies): Promise<Simulation> {
  const none = { events: [], durationUs: 0, displays: [], performance: null }
  if (!SIMULATED_BOARDS.has(project.boardId)) return { ...none, check: { name: 'Simulation', status: 'skipped', summary: `${project.boardId} projects are compiled only; Studio simulates the Uno and the Raspberry Pi`, details: [] } }
  if (build.status !== 'passed') return { ...none, check: { name: 'Simulation', status: 'skipped', summary: build.status === 'unavailable' ? 'Not run because the project could not be built here' : 'Not run because the build failed', details: [] } }
  const circuit: Circuit = project.circuit || { parts: [], nets: [] }
  const controls = { ...options.pots, ...options.sensors }
  const inputs = digitalInputs(circuit, new Set(options.press), controls)
  if (project.boardId === 'uno') {
    if (!build.artifact?.content) return { ...none, check: { name: 'Simulation', status: 'unavailable', summary: 'The build produced no firmware to run', details: [] } }
    const specs = displaySpecs(circuit, 'uno'), screens = specs.map(createDisplay)
    const engine = new UnoEngine(build.artifact.content, screens, busSensorSpecs(circuit, 'uno', controls).map(createBusSensor))
    for (const [pin, high] of Object.entries(inputs)) engine.input(Number(pin), high)
    for (const [channel, volts] of Object.entries(analogInputs(circuit, controls))) engine.analog(Number(channel), volts)
    for (const { trig, echo, cm } of rangers(circuit, controls)) engine.ranger(trig, echo, cm)
    for (const { pin, kind, celsius, humidity } of climates(circuit, controls)) engine.climate(pin, kind, celsius, humidity)
    for (const { clk, dt, steps } of encoders(circuit, controls)) engine.encoder(clk, dt, steps)
    const result = runBatch(engine, options.seconds)
    const details = [result.dropped ? `${result.dropped} events beyond the trace limit were not kept` : ''].filter(Boolean)
    const wiring = displayWiring(circuit, 'uno'), labels = new Map(circuit.parts.map(p => [p.id, p.label]))
    const displays = Object.entries(wiring).map(([id, w]) => {
      const screen = screens[specs.findIndex(s => s.id === id)]
      const state = screen?.state()
      return { id, label: labels.get(id) || id, summary: state ? displaySummary(state) : w.problem!, lines: state ? displayLines(state) : [], problem: w.problem }
    })
    const cost = performanceOf(result.durationUs, result.wallMs, megabytes(process.memoryUsage().rss))
    return { events: result.events, durationUs: result.durationUs, displays, performance: cost, check: { name: 'Simulation', status: 'passed', summary: `Ran ${(result.durationUs / 1e6).toFixed(1)} s of simulated time on the AVR8js Uno emulator`, details } }
  }
  const result = await deps.runPython({ files: project.files.filter(f => f.name.endsWith('.py')), seconds: options.seconds, inputs, driven: drivenPins(circuit, controls), rangers: rangers(circuit, controls) })
  if ('failure' in result) return { ...none, check: { name: 'Simulation', status: 'unavailable', summary: result.failure, details: [] } }
  const details = [result.notice || '', result.dropped ? `${result.dropped} events beyond the trace limit were not kept` : ''].filter(Boolean)
  // The traceback is in the serial output already; the summary carries its last line.
  const cost = result.wallMs === undefined ? null : performanceOf(result.durationUs, result.wallMs, result.memoryMb ?? 0, result.startMs)
  if (result.error) return { events: result.events, durationUs: result.durationUs, displays: [], performance: cost, check: { name: 'Simulation', status: 'failed', summary: `The script stopped with an error: ${result.error.split('\n').filter(Boolean).at(-1)}`, details: [] } }
  return { events: result.events, durationUs: result.durationUs, displays: [], performance: cost, check: { name: 'Simulation', status: 'passed', summary: `Ran ${(result.durationUs / 1e6).toFixed(1)} s of simulated time in the Raspberry Pi Python simulation`, details } }
}

export function validateOptions(options: RunOptions) {
  for (const id of options.challenges) if (!CHALLENGES.some(c => c.id === id)) throw new UsageError(`Unknown challenge "${id}". Known: ${CHALLENGES.map(c => c.id).join(', ')}`)
  if (!Number.isFinite(options.seconds) || options.seconds <= 0) throw new UsageError('--seconds must be a positive number')
  for (const [id, position] of Object.entries(options.pots)) if (!(position >= 0 && position <= 1)) throw new UsageError(`--pot ${id} must be between 0 and 1`)
  if (options.minSpeed !== undefined && !(options.minSpeed > 0)) throw new UsageError('--min-speed must be a positive number')
  if (options.maxMemoryMb !== undefined && !(options.maxMemoryMb > 0)) throw new UsageError('--max-memory must be a positive number of megabytes')
}

export async function runProject(bundle: unknown, options: RunOptions, deps: Dependencies): Promise<Report> {
  validateOptions(options)
  const { project, build, wiring } = await deps.backendChecks(bundle)
  const limit = MAX_SECONDS[project.boardId]
  if (limit && options.seconds > limit) throw new UsageError(`--seconds can be at most ${limit} for ${project.boardId}`)
  for (const id of options.press) if (!project.circuit?.parts.some(p => p.id === id && (p.kind === 'button' || p.kind === 'joystick' || p.kind === 'encoder'))) throw new UsageError(`--press ${id}: the circuit has no button, joystick or rotary encoder with that id`)
  for (const id of Object.keys(options.pots)) if (!project.circuit?.parts.some(p => p.id === id && p.kind === 'potentiometer')) throw new UsageError(`--pot ${id}: the circuit has no potentiometer with that id`)
  for (const [key, reading] of Object.entries(options.sensors || {})) {
    const [id, quantity] = key.split(':')
    const part = project.circuit?.parts.find(p => p.id === id)
    if (part && isBusSensor(part.kind)) {
      const spec = BUS_SENSORS[part.kind], q = spec.quantities.find(q => q.key === (quantity ?? ''))
      if (!q) throw new UsageError(`--sensor ${key}: the ${spec.name} takes ${spec.quantities.map(q => q.key ? `<part>:${q.key}` : '<part>').join(', ')}`)
      if (!(reading >= q.min && reading <= q.max)) throw new UsageError(`--sensor ${key} must be between ${q.min} and ${q.max} ${q.unit}`)
      continue
    }
    if (!part || !isSensor(part.kind)) throw new UsageError(`--sensor ${id}: the circuit has no light, temperature, motion, distance, gas, flame, sound, soil moisture, rain, DHT, BME280 or MPU-6050 sensor with that id`)
    if (quantity !== undefined && (quantity !== 'humidity' || !isClimate(part.kind))) throw new UsageError(`--sensor ${key}: only a DHT11, DHT22, BME280 or MPU-6050 takes a second reading, such as <part>:humidity=<percent>`)
    if (quantity === 'humidity' && isClimate(part.kind)) {
      const range = HUMIDITY[part.kind]
      if (!(reading >= range.min && reading <= range.max)) throw new UsageError(`--sensor ${key} must be between ${range.min} and ${range.max} %`)
      continue
    }
    const { min, max, unit } = SENSORS[part.kind]
    if (!(reading >= min && reading <= max)) throw new UsageError(`--sensor ${id} must be between ${min} and ${max} ${unit}`)
  }

  const checks = [buildCheck(build), wiringCheck(wiring)]
  const run = await simulate(project, build, options, deps)
  checks.push(run.check)
  const serial = run.events.map(e => e.serial || '').join('')
  const ran = run.check.status === 'passed' || run.check.status === 'failed'
  for (const text of options.expectSerial) {
    const found = serial.includes(text.replace(/\\n/g, '\n'))
    checks.push({ name: 'Serial', status: !ran ? 'skipped' : found ? 'passed' : 'failed', summary: `${found ? 'Printed' : 'Did not print'} "${text}"`, details: [] })
  }
  const lcds = run.displays.filter(d => circuitKind(project, d.id) === 'lcd')
  for (const text of options.expectLcd ?? []) {
    if (!lcds.length) { checks.push({ name: 'LCD', status: 'failed', summary: `The circuit has no LCD to show "${text}"`, details: [] }); continue }
    const found = lcds.some(d => d.lines.join('\n').includes(text.replace(/\\n/g, '\n')))
    checks.push({ name: 'LCD', status: !ran ? 'skipped' : found ? 'passed' : 'failed', summary: `${found ? 'Showed' : 'Did not show'} "${text}"`, details: found || !ran ? [] : lcds.map(d => `${d.id}: ${d.lines.length ? d.lines.map(l => `"${l}"`).join(' / ') : d.problem || 'blank'}`) })
  }
  for (const id of options.expectDisplay ?? []) {
    const kind = circuitKind(project, id)
    if (kind !== 'lcd' && kind !== 'oled') { checks.push({ name: 'Display', status: 'failed', summary: `The circuit has no display called ${id}`, details: [] }); continue }
    const display = run.displays.find(d => d.id === id)
    const shown = !!display && !display.problem && display.lines.some(line => line.trim())
    checks.push({ name: 'Display', status: !ran ? 'skipped' : shown ? 'passed' : 'failed', summary: `${id} ${shown ? 'showed something' : 'showed nothing'} at the end of the run`, details: shown || !ran || !display ? [] : [display.problem || display.summary] })
  }
  const measured = run.performance
  if (options.minSpeed !== undefined) {
    const fast = !!measured && measured.speed >= options.minSpeed
    checks.push({ name: 'Speed', status: !measured ? 'skipped' : fast ? 'passed' : 'failed', summary: measured ? `Ran at ${measured.speed}x real time (budget: at least ${options.minSpeed}x)` : 'Not measured because the simulation did not run', details: [] })
  }
  if (options.maxMemoryMb !== undefined) {
    const small = !!measured && measured.memoryMb <= options.maxMemoryMb
    checks.push({ name: 'Memory', status: !measured ? 'skipped' : small ? 'passed' : 'failed', summary: measured ? `Used ${measured.memoryMb} MB (budget: at most ${options.maxMemoryMb} MB)` : 'Not measured because the simulation did not run', details: [] })
  }
  for (const id of options.challenges) {
    const challenge = CHALLENGES.find(c => c.id === id)!
    if (challenge.board !== project.boardId) { checks.push({ name: `Challenge ${id}`, status: 'failed', summary: `This challenge is for ${challenge.board}; the project is ${project.boardId}`, details: [] }); continue }
    if (!ran) { checks.push({ name: `Challenge ${id}`, status: 'skipped', summary: 'Not checked because the simulation did not run', details: [] }); continue }
    const outcome = challenge.check(run.events)
    checks.push({ name: `Challenge ${id}`, status: outcome.done ? 'passed' : 'failed', summary: `${challenge.title}: ${outcome.detail}`, details: [] })
  }
  const status = checks.some(c => c.status === 'failed') ? 'failed' : checks.some(c => c.status === 'unavailable') ? 'unavailable' : 'passed'
  return { project: { name: project.name, boardId: project.boardId }, status, checks, serial, simulatedUs: run.durationUs, pins: pinTimings(run.events), displays: run.displays, performance: run.performance, events: run.events }
}

const circuitKind = (project: ProjectContent, id: string) => project.circuit?.parts.find(p => p.id === id)?.kind

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** Runs the backend's build and wiring check (app/cli_checks.py) through scripts/backend.mjs, which manages its Python. */
export function backendChecks(bundle: unknown): Promise<BackendResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repositoryRoot, 'scripts', 'backend.mjs'), '--checks'], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
    const out: Buffer[] = []
    child.stdout.on('data', chunk => out.push(chunk))
    child.on('error', reject)
    child.on('close', code => {
      let parsed: { error?: string } & Partial<BackendResult>
      try { parsed = JSON.parse(Buffer.concat(out).toString('utf8')) } catch { return reject(new Error(`The backend checks exited with code ${code} and no result`)) }
      if (parsed.error) return reject(new UsageError(parsed.error))
      resolve(parsed as BackendResult)
    })
    child.stdin.end(JSON.stringify(bundle))
  })
}

/** Measured timing of each digital pin that changed during the run, in pin order. */
export function pinTimings(events: TraceEvent[]): Measurement[] {
  return Object.entries(channelsOf(events)).filter(([, edges]) => edges.length > 1)
    .sort(([a], [b]) => comparePins(a, b)).map(([pin, edges]) => measure(pin, edges))
}

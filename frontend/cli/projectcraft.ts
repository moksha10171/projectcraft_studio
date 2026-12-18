/**
 * pnpm projectcraft run <bundle.json | folder> [options]
 * pnpm projectcraft batch <list.txt> [--summary <file>] [--json]
 *
 * Builds, wiring-checks, simulates and checks a project without a browser. Exit status: 0 when every check passed,
 * 1 when a check failed, 2 when the project could not be run (bad arguments or bundle, toolchain not installed).
 */
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { formatFrequency, toVcd } from '../features/execution/signal-analysis'
import { CHALLENGES } from '../features/lessons/challenges'
import { parseList } from './batch'
import { formatBatchMarkdown, formatMarkdown, formatPerformance, type BatchEntry } from './markdown'
import { runPythonConfined } from './sandbox'
import { backendChecks, loadProject, runProject, UsageError, type Report, type RunOptions } from './runner'

const HELP = `Usage: pnpm projectcraft run <bundle.json | folder> [options]
       pnpm projectcraft batch <list.txt> [--summary <file>] [--json]

Builds a project with the real toolchain, checks its wiring, runs it in the simulator and checks the result.
A folder of .ino or .py files works as well as a bundle exported from Studio; a Wokwi diagram.json in the
folder brings its board and circuit.

Options:
  --seconds <n>          Simulated time to run (default 5; at most 60 on the Uno, 30 on the Raspberry Pi)
  --board <id>           Board for a folder: uno, nano, mega or pi4 (default: uno for .ino, pi4 for .py)
  --expect-serial <text> Fail unless the program prints this text (repeatable; \\n for a line break)
  --expect-lcd <text>    Fail unless an LCD in the circuit shows this text at the end (repeatable; \\n spans both lines)
  --expect-display <id>  Fail unless the LCD or OLED with this id is on and shows something at the end (repeatable)
  --challenge <id>       Fail unless the run completes this challenge (repeatable): ${CHALLENGES.map(c => c.id).join(', ')}
  --press <part>         Hold this push-button, joystick or rotary encoder knob down for the whole run (repeatable)
  --pot <part>=<0..1>    Set a potentiometer's position (repeatable; default 0.5)
  --sensor <part>=<n>    Set a sensor's reading: lux for a light sensor, °C for a temperature, DHT11, DHT22 or BME280 sensor, degrees of pitch for an MPU-6050, 1 or 0 for a motion sensor, cm for a distance sensor, 0 to 100 % for a gas, flame, sound, soil moisture or rain sensor (repeatable)
                         <part>:humidity=<n> sets a DHT11, DHT22 or BME280's relative humidity in %
                         <part>:pressure=<n> sets a BME280's air pressure in hPa; <part>:roll=<n> an MPU-6050's roll in degrees
  --min-speed <x>        Fail unless the simulation runs at least x times real time (1 is real time)
  --max-memory <MB>      Fail if the simulating process uses more than this much memory
  --vcd <file>           Write the recorded pin activity as a VCD file for GTKWave or PulseView
  --summary <file>       Append the report to this file as Markdown (in GitHub Actions: "$GITHUB_STEP_SUMMARY")
  --json                 Print the report as JSON
  -h, --help             Show this help

batch runs every project in a list, one per line, written as the arguments of run: the project first, then its
options, for example: examples/arduino-led-blink --seconds 3 --expect-serial "ready". Paths are relative to where
the command was typed. Blank lines and lines starting with # are skipped.

Exit status: 0 every check passed, 1 a check failed, 2 a project could not be run.`

interface Arguments extends RunOptions { target: string; board?: string; vcd?: string; summary?: string; json: boolean }
interface BatchArguments { list: string; summary?: string; json: boolean }

export function parseArguments(argv: string[]): Arguments | 'help' {
  if (!argv.length || argv.includes('-h') || argv.includes('--help')) return 'help'
  const [command, ...rest] = argv
  if (command !== 'run') throw new UsageError(`Unknown command "${command}". Try: pnpm projectcraft run <bundle.json | folder> or pnpm projectcraft batch <list.txt>`)
  const parsed: Arguments = { target: '', seconds: 5, challenges: [], expectSerial: [], expectLcd: [], expectDisplay: [], press: [], pots: {}, sensors: {}, json: false }
  for (let i = 0; i < rest.length; i++) {
    const option = rest[i]
    const value = () => {
      const next = rest[++i]
      if (next === undefined || next.startsWith('--')) throw new UsageError(`${option} needs a value`)
      return next
    }
    if (option === '--seconds') parsed.seconds = Number(value())
    else if (option === '--board') {
      const board = value()
      if (!['uno', 'nano', 'mega', 'pi4'].includes(board)) throw new UsageError(`--board must be uno, nano, mega or pi4, not "${board}"`)
      parsed.board = board
    } else if (option === '--expect-serial') parsed.expectSerial.push(value())
    else if (option === '--expect-lcd') parsed.expectLcd!.push(value())
    else if (option === '--expect-display') parsed.expectDisplay!.push(value())
    else if (option === '--challenge') parsed.challenges.push(value())
    else if (option === '--press') parsed.press.push(value())
    else if (option === '--pot') {
      const [id, position] = value().split('=')
      if (!id || position === undefined || position.trim() === '') throw new UsageError('--pot takes <part>=<position>, for example --pot pot1=0.25')
      parsed.pots[id] = Number(position)
    } else if (option === '--sensor') {
      const [id, reading] = value().split('=')
      if (!id || reading === undefined || reading.trim() === '') throw new UsageError('--sensor takes <part>=<reading>, for example --sensor light1=50')
      parsed.sensors![id] = Number(reading)
    } else if (option === '--min-speed') parsed.minSpeed = Number(value())
    else if (option === '--max-memory') parsed.maxMemoryMb = Number(value())
    else if (option === '--vcd') parsed.vcd = value()
    else if (option === '--summary') parsed.summary = value()
    else if (option === '--json') parsed.json = true
    else if (option.startsWith('-')) throw new UsageError(`Unknown option ${option}`)
    else if (parsed.target) throw new UsageError(`Only one project can be run at a time (got ${parsed.target} and ${option})`)
    else parsed.target = option
  }
  if (!parsed.target) throw new UsageError('Name a bundle (.json) or a folder to run')
  return parsed
}

export function parseBatchArguments(argv: string[]): BatchArguments {
  const parsed: BatchArguments = { list: '', json: false }
  for (let i = 0; i < argv.length; i++) {
    const option = argv[i]
    if (option === '--summary') {
      const next = argv[++i]
      if (next === undefined || next.startsWith('--')) throw new UsageError('--summary needs a value')
      parsed.summary = next
    } else if (option === '--json') parsed.json = true
    else if (option.startsWith('-')) throw new UsageError(`Unknown option ${option} (batch takes --summary and --json; put run options on each project's line)`)
    else if (parsed.list) throw new UsageError(`batch takes one list (got ${parsed.list} and ${option})`)
    else parsed.list = option
  }
  if (!parsed.list) throw new UsageError('Name a list of projects, one per line')
  return parsed
}

/** Arguments for each line of a project list. A line that is not a valid run is reported, and the other lines still run. */
export function batchRuns(text: string): ({ line: number; target: string; args: Arguments } | { line: number; target: string; error: string })[] {
  return parseList(text).map(({ line, args }) => {
    const target = args.find(arg => !arg.startsWith('-')) ?? `line ${line}`
    try {
      if (args.includes('--json') || args.includes('--summary')) throw new UsageError('--json and --summary go on the batch command, not on a project line')
      const parsed = parseArguments(['run', ...args])
      if (parsed === 'help') throw new UsageError('--help is not a project')
      return { line, target: parsed.target, args: parsed }
    } catch (error) {
      return { line, target, error: `line ${line}: ${error instanceof Error ? error.message : String(error)}` }
    }
  })
}

/** 1 when any check failed, otherwise 2 when anything could not run, otherwise 0. */
export function exitStatus(statuses: BatchEntry['status'][]): number {
  if (statuses.includes('failed')) return 1
  return statuses.every(status => status === 'passed') ? 0 : 2
}

const MARK: Record<string, string> = { passed: 'PASS', failed: 'FAIL', skipped: 'SKIP', unavailable: 'N/A ' }

export function formatReport(report: Report): string {
  const lines = [`${report.project.name} (${report.project.boardId})`, '']
  for (const check of report.checks) {
    lines.push(`${MARK[check.status]}  ${check.name}: ${check.summary}`)
    for (const detail of check.details.slice(0, 20)) lines.push(`        ${detail}`)
  }
  const timed = report.pins.filter(pin => pin.cycles > 0)
  if (timed.length) {
    lines.push('', 'Pins:')
    for (const pin of timed.slice(0, 20)) lines.push(`  ${pin.pin.padEnd(7)} ${formatFrequency(pin.frequencyHz)}, high ${pin.dutyPercent?.toFixed(1)} % of the time, ${pin.cycles} cycle${pin.cycles === 1 ? '' : 's'}`)
  }
  for (const display of report.displays) {
    lines.push('', `${display.label} (${display.id}): ${display.summary}`)
    if (display.lines.length) lines.push(...display.lines.map(line => `  |${line}`))
  }
  if (report.performance) lines.push('', `Performance: ${formatPerformance(report.performance)}`)
  if (report.serial) {
    const shown = report.serial.length > 2000 ? `${report.serial.slice(0, 2000)}\n… (${report.serial.length - 2000} more characters)` : report.serial
    lines.push('', 'Serial output:', ...shown.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(line => `  ${line}`))
  }
  lines.push('', `Result: ${report.status === 'unavailable' ? 'could not run every check' : report.status}`)
  return lines.join('\n')
}

async function runOne(args: Arguments, base: string): Promise<Report> {
  const bundle = await loadProject(path.resolve(base, args.target), args.board)
  const report = await runProject(bundle, args, { backendChecks, runPython: request => runPythonConfined(request) })
  if (args.vcd) {
    if (report.events.length) await writeFile(path.resolve(base, args.vcd), toVcd(report.events, report.simulatedUs))
    else report.checks.push({ name: 'VCD', status: 'skipped', summary: 'No pin activity was recorded, so no VCD file was written', details: [] })
  }
  return report
}

const forJson = (report: Report) => ({ ...report, events: undefined, eventCount: report.events.length })

async function batch(args: BatchArguments, base: string): Promise<number> {
  const runs = batchRuns(await readFile(path.resolve(base, args.list), 'utf8').catch(() => { throw new UsageError(`${args.list} does not exist`) }))
  if (!runs.length) throw new UsageError(`${args.list} names no projects`)
  const entries: BatchEntry[] = []
  const reports: string[] = []
  const json: unknown[] = []
  for (const run of runs) {
    if (!args.json) console.log(`== ${run.target}`)
    let entry: BatchEntry
    if ('error' in run) entry = { target: run.target, status: 'error', message: run.error }
    else {
      try {
        const report = await runOne(run.args, base)
        entry = { target: run.target, status: report.status, name: report.project.name, performance: report.performance }
        reports.push(formatMarkdown(report, run.target))
        if (args.json) json.push({ target: run.target, report: forJson(report) })
        else console.log(formatReport(report))
      } catch (error) {
        entry = { target: run.target, status: 'error', message: error instanceof Error ? error.message : String(error) }
      }
    }
    if (entry.status === 'error') {
      if (args.json) json.push({ target: run.target, error: entry.message })
      else console.log(`Could not run: ${entry.message}`)
    }
    if (!args.json) console.log('')
    entries.push(entry)
  }
  const passed = entries.filter(entry => entry.status === 'passed').length
  if (args.json) console.log(JSON.stringify(json, null, 2))
  else console.log(`${entries.length} project${entries.length === 1 ? '' : 's'}: ${passed} passed, ${entries.length - passed} did not.`)
  if (args.summary) await appendFile(path.resolve(base, args.summary), [formatBatchMarkdown(entries), ...reports].join('\n'))
  return exitStatus(entries.map(entry => entry.status))
}

async function main() {
  // pnpm runs package scripts from the repository root; paths on the command line are relative to where it was typed.
  const base = process.env.INIT_CWD || process.cwd()
  const argv = process.argv.slice(2)
  try {
    if (argv[0] === 'batch' && !argv.includes('-h') && !argv.includes('--help')) { process.exitCode = await batch(parseBatchArguments(argv.slice(1)), base); return }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    if (error instanceof UsageError) console.error('Run pnpm projectcraft --help for the options.')
    process.exitCode = 2; return
  }
  let args: Arguments | 'help'
  try { args = parseArguments(argv) } catch (error) {
    console.error(error instanceof Error ? error.message : error); console.error('Run pnpm projectcraft --help for the options.'); process.exitCode = 2; return
  }
  if (args === 'help') { console.log(HELP); return }
  try {
    const report = await runOne(args, base)
    if (args.summary) await appendFile(path.resolve(base, args.summary), formatMarkdown(report, args.target))
    if (args.json) console.log(JSON.stringify(forJson(report), null, 2))
    else console.log(formatReport(report))
    process.exitCode = report.status === 'passed' ? 0 : report.status === 'failed' ? 1 : 2
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 2
  }
}

if (process.argv[1] && /projectcraft\.(ts|mts|js|mjs)$/.test(process.argv[1])) void main()

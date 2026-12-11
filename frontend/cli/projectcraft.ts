/**
 * pnpm projectcraft run <bundle.json | folder> [options]
 *
 * Builds, wiring-checks, simulates and checks a project without a browser. Exit status: 0 when every check passed,
 * 1 when a check failed, 2 when the project could not be run (bad arguments or bundle, toolchain not installed).
 */
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { formatFrequency, toVcd } from '../features/execution/signal-analysis'
import { CHALLENGES } from '../features/lessons/challenges'
import { runPythonConfined } from './sandbox'
import { backendChecks, loadProject, runProject, UsageError, type Report, type RunOptions } from './runner'

const HELP = `Usage: pnpm projectcraft run <bundle.json | folder> [options]

Builds a project with the real toolchain, checks its wiring, runs it in the simulator and checks the result.
A folder of .ino or .py files works as well as a bundle exported from Studio.

Options:
  --seconds <n>          Simulated time to run (default 5; at most 60 on the Uno, 30 on the Raspberry Pi)
  --board <id>           Board for a folder: uno, nano, mega or pi4 (default: uno for .ino, pi4 for .py)
  --expect-serial <text> Fail unless the program prints this text (repeatable; \\n for a line break)
  --expect-lcd <text>    Fail unless an LCD in the circuit shows this text at the end (repeatable; \\n spans both lines)
  --challenge <id>       Fail unless the run completes this challenge (repeatable): ${CHALLENGES.map(c => c.id).join(', ')}
  --press <part>         Hold this push-button down for the whole run (repeatable)
  --pot <part>=<0..1>    Set a potentiometer's position (repeatable; default 0.5)
  --vcd <file>           Write the recorded pin activity as a VCD file for GTKWave or PulseView
  --json                 Print the report as JSON
  -h, --help             Show this help

Exit status: 0 every check passed, 1 a check failed, 2 the project could not be run.`

interface Arguments extends RunOptions { target: string; board?: string; vcd?: string; json: boolean }

export function parseArguments(argv: string[]): Arguments | 'help' {
  if (!argv.length || argv.includes('-h') || argv.includes('--help')) return 'help'
  const [command, ...rest] = argv
  if (command !== 'run') throw new UsageError(`Unknown command "${command}". Try: pnpm projectcraft run <bundle.json | folder>`)
  const parsed: Arguments = { target: '', seconds: 5, challenges: [], expectSerial: [], expectLcd: [], press: [], pots: {}, json: false }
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
    else if (option === '--challenge') parsed.challenges.push(value())
    else if (option === '--press') parsed.press.push(value())
    else if (option === '--pot') {
      const [id, position] = value().split('=')
      if (!id || position === undefined || position.trim() === '') throw new UsageError('--pot takes <part>=<position>, for example --pot pot1=0.25')
      parsed.pots[id] = Number(position)
    } else if (option === '--vcd') parsed.vcd = value()
    else if (option === '--json') parsed.json = true
    else if (option.startsWith('-')) throw new UsageError(`Unknown option ${option}`)
    else if (parsed.target) throw new UsageError(`Only one project can be run at a time (got ${parsed.target} and ${option})`)
    else parsed.target = option
  }
  if (!parsed.target) throw new UsageError('Name a bundle (.json) or a folder to run')
  return parsed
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
  if (report.serial) {
    const shown = report.serial.length > 2000 ? `${report.serial.slice(0, 2000)}\n… (${report.serial.length - 2000} more characters)` : report.serial
    lines.push('', 'Serial output:', ...shown.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(line => `  ${line}`))
  }
  lines.push('', `Result: ${report.status === 'unavailable' ? 'could not run every check' : report.status}`)
  return lines.join('\n')
}

async function main() {
  // pnpm runs package scripts from the repository root; paths on the command line are relative to where it was typed.
  const base = process.env.INIT_CWD || process.cwd()
  let args: Arguments | 'help'
  try { args = parseArguments(process.argv.slice(2)) } catch (error) {
    console.error(error instanceof Error ? error.message : error); console.error('Run pnpm projectcraft --help for the options.'); process.exitCode = 2; return
  }
  if (args === 'help') { console.log(HELP); return }
  try {
    const bundle = await loadProject(path.resolve(base, args.target), args.board)
    const report = await runProject(bundle, args, { backendChecks, runPython: request => runPythonConfined(request) })
    if (args.vcd) {
      if (report.events.length) await writeFile(path.resolve(base, args.vcd), toVcd(report.events, report.simulatedUs))
      else report.checks.push({ name: 'VCD', status: 'skipped', summary: 'No pin activity was recorded, so no VCD file was written', details: [] })
    }
    if (args.json) console.log(JSON.stringify({ ...report, events: undefined, eventCount: report.events.length }, null, 2))
    else console.log(formatReport(report))
    process.exitCode = report.status === 'passed' ? 0 : report.status === 'failed' ? 1 : 2
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 2
  }
}

if (process.argv[1] && /projectcraft\.(ts|mts|js|mjs)$/.test(process.argv[1])) void main()

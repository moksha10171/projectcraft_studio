/**
 * Markdown reports for `pnpm projectcraft run --summary` and `batch --summary`: the format GitHub shows as a job summary
 * ($GITHUB_STEP_SUMMARY) and in pull request comments. Text from the project (names, serial output, diagnostics) is
 * escaped so it cannot add HTML or break out of a table or code block.
 */
import { formatFrequency } from '../features/execution/signal-analysis'
import type { RunPerformance, Report, Status } from './runner'

const STATUS: Record<Status, string> = { passed: 'Passed', failed: 'Failed', skipped: 'Skipped', unavailable: 'Not run' }
const RESULT: Record<Report['status'], string> = { passed: 'passed', failed: 'failed', unavailable: 'could not run every check' }

/** Text safe inside a Markdown table cell or heading: no HTML, no pipes, no line breaks, no link or emphasis syntax. */
export function inline(text: string, limit = 300): string {
  const flat = text.replace(/\r?\n+/g, ' ').trim()
  const clipped = flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat
  return clipped.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/([\\`*_[\]|#!])/g, '\\$1')
}

/** A path as inline code, safe in a table cell. */
export function code(text: string): string {
  return `\`${text.replace(/[\r\n]+/g, ' ').replace(/`/g, "'").replace(/\|/g, '\\|')}\``
}

/** A fenced code block whose fence is longer than any run of backticks in the text, so the text cannot close it. */
export function fenced(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(m => m[0].length))
  const fence = '`'.repeat(Math.max(3, longest + 1))
  return `${fence}text\n${text.replace(/\r/g, '').replace(/\n$/, '')}\n${fence}`
}

/** One project's report: a heading with its result, a table of checks, then failure details, pins, displays and serial output. */
export function formatMarkdown(report: Report, target: string): string {
  const out = [`### ${inline(report.project.name, 120)} (${report.project.boardId}): ${RESULT[report.status]}`, '', code(target), '']
  out.push('| Check | Result | Summary |', '| --- | --- | --- |')
  for (const check of report.checks) out.push(`| ${inline(check.name, 60)} | ${STATUS[check.status]} | ${inline(check.summary)} |`)
  const detailed = report.checks.filter(check => check.status !== 'passed' && check.details.length)
  for (const check of detailed) {
    out.push('', `**${inline(check.name, 60)}**`, '', ...check.details.slice(0, 20).map(detail => `- ${inline(detail)}`))
    if (check.details.length > 20) out.push(`- … ${check.details.length - 20} more`)
  }
  const timed = report.pins.filter(pin => pin.cycles > 0)
  if (timed.length) {
    out.push('', '| Pin | Frequency | High | Cycles |', '| --- | --- | --- | --- |')
    for (const pin of timed.slice(0, 20)) out.push(`| ${inline(pin.pin, 12)} | ${formatFrequency(pin.frequencyHz)} | ${pin.dutyPercent?.toFixed(1) ?? '?'} % | ${pin.cycles} |`)
  }
  for (const display of report.displays) {
    out.push('', `**${inline(display.label, 60)} (${inline(display.id, 40)})**: ${inline(display.summary)}`)
    if (display.lines.length) out.push('', fenced(display.lines.join('\n')))
  }
  if (report.performance) out.push('', `**Performance**: ${formatPerformance(report.performance)}`)
  if (report.serial) {
    const shown = report.serial.length > 4000 ? `${report.serial.slice(0, 4000)}\n… (${report.serial.length - 4000} more characters)` : report.serial
    out.push('', '<details><summary>Serial output</summary>', '', fenced(shown), '', '</details>')
  }
  return `${out.join('\n')}\n`
}

export interface BatchEntry { target: string; status: Report['status'] | 'error'; name?: string; message?: string; performance?: RunPerformance | null }

/** For example "simulated in 150 ms (13.3x real time), 120 MB". */
export function formatPerformance(performance: RunPerformance): string {
  const took = performance.wallMs < 1000 ? `${performance.wallMs} ms` : `${(performance.wallMs / 1000).toFixed(2)} s`
  const start = performance.startMs === undefined ? '' : ` after ${(performance.startMs / 1000).toFixed(2)} s to start Python`
  return `simulated in ${took} (${performance.speed}x real time)${start}, ${performance.memoryMb} MB`
}

/** The table at the top of a batch summary: one row per project and a count of each result. */
export function formatBatchMarkdown(entries: BatchEntry[]): string {
  const count = (status: BatchEntry['status']) => entries.filter(entry => entry.status === status).length
  const notRun = count('unavailable') + count('error')
  const out = ['## ProjectCraft', '', `${entries.length} project${entries.length === 1 ? '' : 's'}: ${count('passed')} passed, ${count('failed')} failed, ${notRun} could not run.`, '']
  out.push('| Project | Result | Speed | Memory |', '| --- | --- | --- | --- |')
  for (const entry of entries) {
    const result = entry.status === 'error' ? `Could not run: ${inline(entry.message ?? '')}` : RESULT[entry.status].replace(/^./, c => c.toUpperCase())
    const speed = entry.performance ? `${entry.performance.speed}x` : '-', memory = entry.performance ? `${entry.performance.memoryMb} MB` : '-'
    out.push(`| ${code(entry.target)}${entry.name ? ` ${inline(entry.name, 80)}` : ''} | ${result} | ${speed} | ${memory} |`)
  }
  return `${out.join('\n')}\n`
}

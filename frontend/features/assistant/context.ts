import type { Diagnostic, TraceEvent, WiringReport } from '../project/types'
import { transcript } from '../execution/serial-plot'

export type ContextKind = 'file' | 'problems' | 'serial' | 'wiring'

/** Something from the Studio the user can add to a message with the composer's plus button. */
export interface ContextItem { kind: ContextKind; label: string; detail: string; body: string; lang: string }

export const CONTEXT_LIMIT = 6000
export const SERIAL_LINES = 50

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function trim(body: string, keepEnd: boolean) {
  if (body.length <= CONTEXT_LIMIT) return body
  return keepEnd ? `(earlier output trimmed)\n${body.slice(-CONTEXT_LIMIT)}` : `${body.slice(0, CONTEXT_LIMIT)}\n(trimmed)`
}

/** What can be added right now. Items with nothing in them are left out, so the menu never offers an empty one. */
export function contextItems({ file, diagnostics, events, wiring }: { file?: { name: string; content: string }; diagnostics?: Diagnostic[]; events?: TraceEvent[]; wiring?: WiringReport | null }): ContextItem[] {
  const items: ContextItem[] = []
  if (file?.content.trim()) items.push({ kind: 'file', label: file.name, detail: plural(file.content.split('\n').length, 'line'), body: trim(file.content, false), lang: file.name.endsWith('.py') ? 'python' : file.name.endsWith('.md') ? 'markdown' : 'cpp' })
  if (diagnostics?.length) items.push({ kind: 'problems', label: 'Build Problems', detail: `${plural(diagnostics.length, 'problem')} from the last build`, lang: 'text',
    body: trim(diagnostics.map(d => `${d.severity}: ${d.file ? `${d.file}:${d.line ?? '?'}: ` : ''}${d.message}`).join('\n'), false) })
  const printed = transcript(events || []).filter(part => !part.typed).map(part => part.text).join('').replace(/\n+$/, '')
  if (printed.trim()) {
    const lines = printed.split('\n').slice(-SERIAL_LINES)
    items.push({ kind: 'serial', label: 'Serial Output', detail: `Last ${plural(lines.length, 'line')}`, body: trim(lines.join('\n'), true), lang: 'text' })
  }
  if (wiring) {
    const findings = wiring.findings.filter(f => f.severity !== 'info')
    items.push({ kind: 'wiring', label: 'Wiring Check', detail: findings.length ? plural(findings.length, 'finding') : 'No problems found', lang: 'text',
      body: trim(findings.length ? findings.map(f => `${f.severity} ${f.code}${f.line ? ` (${f.file}:${f.line})` : ''}: ${f.message}`).join('\n') : wiring.summary, false) })
  }
  return items
}

/** The message as sent: the user's words, then each added item in a fenced block the model can read. */
export function withContext(text: string, items: ContextItem[]) {
  if (!items.length) return text
  const blocks = items.map(item => {
    const fence = item.body.includes('```') ? '~~~~' : '```'
    const title = item.kind === 'file' ? `Open file ${item.label}` : item.label
    return `**${title}**\n${fence}${item.lang}\n${item.body}\n${fence}`
  })
  return `${text}\n\n${blocks.join('\n\n')}`
}

/**
 * Project lists for `pnpm projectcraft batch <list>` and the GitHub Action: one project per line, written as the
 * arguments of `pnpm projectcraft run` (the project first, then its options). Blank lines and lines starting with #
 * are ignored. Quote an argument that holds spaces with "double" or 'single' quotes. Nothing is run through a shell.
 */
import { UsageError } from './runner'

/** Splits one line into arguments the way a shell would for plain words and quotes, without expanding anything. */
export function splitLine(line: string): string[] {
  const args: string[] = []
  let current = ''
  let started = false
  let quote: '"' | "'" | null = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && (line[i + 1] === '"' || line[i + 1] === '\\')) current += line[++i]
      else current += c
    } else if (c === '"' || c === "'") { quote = c; started = true }
    else if (c === ' ' || c === '\t') { if (started) { args.push(current); current = ''; started = false } }
    else { current += c; started = true }
  }
  if (quote) throw new UsageError(`Unclosed ${quote} quote in: ${line}`)
  if (started) args.push(current)
  return args
}

/** The argument lists in a project list, one per project line. */
export function parseList(text: string): { line: number; args: string[] }[] {
  return text.split(/\r?\n/).flatMap((raw, index) => {
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('#')) return []
    return [{ line: index + 1, args: splitLine(trimmed) }]
  })
}

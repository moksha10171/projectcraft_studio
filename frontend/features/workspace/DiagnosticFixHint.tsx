'use client'
import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { DiagnosticFix } from '../project/types'

/**
 * The fix the backend found for a compiler problem, such as the command that installs a missing library.
 * Studio never runs the command itself: installing software stays a decision for the person at the terminal.
 */
export function DiagnosticFixHint({ fix }: { fix: DiagnosticFix }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = async () => {
    if (!fix.command) return
    try { await navigator.clipboard.writeText(fix.command); setCopied(true) } catch { /* Clipboard denied: the command stays selectable. */ }
  }
  return <div className="diagnostic-fix">
    <p>{fix.summary}</p>
    {fix.command && <div className="fix-command">
      <code>{fix.command}</code>
      <button type="button" className="secondary" onClick={() => void copy()} aria-label={copied ? 'Command Copied' : `Copy Command: ${fix.command}`}>
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{copied ? 'Copied' : 'Copy Command'}
      </button>
      <span className="sr-only" aria-live="polite">{copied ? 'Command copied' : ''}</span>
    </div>}
  </div>
}

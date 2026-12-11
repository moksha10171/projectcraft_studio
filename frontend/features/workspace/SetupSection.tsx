'use client'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, CircleDashed, Loader2, MinusCircle, RefreshCw, XCircle } from 'lucide-react'
import type { DiagnosticFix } from '../project/types'
import { DiagnosticFixHint } from './DiagnosticFixHint'

export type SetupStatus = 'ready' | 'missing' | 'mismatch' | 'blocked' | 'optional' | 'limited' | 'unknown'
export interface SetupItem { id: string; title: string; status: SetupStatus; detail: string; fix?: DiagnosticFix }
export interface SetupReport { arduinoReady: boolean; items: SetupItem[] }

const LABELS: Record<SetupStatus, string> = {
  ready: 'Ready', missing: 'Missing', mismatch: 'Wrong Version', blocked: 'Needs Compiler', optional: 'Optional', limited: 'Limited', unknown: 'Not Checked',
}
const ICONS = { ready: CheckCircle2, missing: XCircle, mismatch: AlertTriangle, blocked: MinusCircle, optional: CircleDashed, limited: AlertTriangle, unknown: CircleDashed }

/** Setup in Studio Settings: what this machine can build and run, and the command that fixes each gap. */
export function SetupSection({ onReport }: { onReport?: (report: SetupReport) => void }) {
  const [report, setReport] = useState<SetupReport | null>(null)
  const [state, setState] = useState<'checking' | 'done' | 'failed'>('checking')

  const check = useCallback(async () => {
    setState('checking')
    try {
      const response = await fetch('/api/workbench/setup', { cache: 'no-store' })
      if (!response.ok) throw new Error(String(response.status))
      const next = await response.json() as SetupReport
      setReport(next); setState('done'); onReport?.(next)
    } catch { setState('failed') }
  }, [onReport])
  useEffect(() => { void check() }, [check])

  return <section aria-labelledby="settings-setup" aria-busy={state === 'checking'}>
    <div className="setup-heading"><h3 id="settings-setup">Setup</h3>
      <button type="button" className="small-button" disabled={state === 'checking'} onClick={() => void check()}>
        {state === 'checking' ? <Loader2 className="spin" size={14} aria-hidden /> : <RefreshCw size={14} aria-hidden />}{state === 'checking' ? 'Checking' : 'Check Again'}
      </button></div>
    {state === 'failed' && <p className="setup-error" role="alert">The backend did not answer, so the setup could not be checked. Start it with pnpm dev, then check again.</p>}
    {report && <ul className="setup-list">{report.items.map(item => {
      const Icon = ICONS[item.status]
      return <li key={item.id} className={`setup-item is-${item.status}`}>
        <div className="setup-row"><Icon size={16} aria-hidden className="setup-icon" /><span className="setup-title">{item.title}</span><span className="setup-status">{LABELS[item.status]}</span></div>
        <p className="setup-detail">{item.detail}</p>
        {item.fix && <DiagnosticFixHint fix={item.fix} />}
      </li>
    })}</ul>}
  </section>
}

'use client'
import { ArrowRight, PackageX } from 'lucide-react'
import type { Diagnostic } from '../project/types'
import { DiagnosticFixHint } from './DiagnosticFixHint'

/** Build problems as cards: what went wrong in plain words, where, and the one step that helps next. */
export function ProblemList({ diagnostics, onJump }: { diagnostics: Diagnostic[]; onJump: (file?: string, line?: number, column?: number) => void }) {
  return <ul className="problem-list" aria-label="Build Problems">
    {diagnostics.map((d, i) => {
      const library = !d.file && !!d.fix?.library
      const where = d.file ? `${d.file}${d.line ? ` · Line ${d.line}` : ''}` : ''
      return <li key={i} className={`problem-card ${d.severity}${library ? ' library' : ''}`}>
        {library
          ? <h3 className="problem-title"><span className="problem-icon"><PackageX size={17} aria-hidden /></span>Library Not Installed</h3>
          : <div className="problem-meta"><span className={`severity ${d.severity}`}>{d.severity}</span>{where && <span>{where}</span>}</div>}
        <p className="problem-message">{d.message}</p>
        {d.fix && <DiagnosticFixHint fix={d.fix} />}
        {d.file && d.line && <button type="button" className="problem-jump" onClick={() => onJump(d.file, d.line, d.column)}>Go To Line {d.line}<ArrowRight size={15} aria-hidden /></button>}
      </li>
    })}
  </ul>
}

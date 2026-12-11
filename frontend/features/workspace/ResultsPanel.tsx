'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'

export const RESULT_TABS = [
  ['problems', 'Problems'], ['output', 'Build Output'], ['serial', 'Serial'], ['plotter', 'Plotter'], ['signals', 'Signals'],
  ['runs', 'Run History'], ['compare', 'Compare'], ['wiring', 'Wiring Check'], ['challenges', 'Challenges'], ['notes', 'Notes'],
] as const

const MIN = 120, DEFAULT = 260, STEP = 24, KEY = 'projectcraft:results-height'
const largest = () => Math.max(MIN, Math.round(window.innerHeight * 0.7))
/** Leave the editor most of a short laptop screen. */
const initial = () => Math.max(MIN, Math.min(300, Math.round(window.innerHeight * 0.34)))

/** The results area: a keyboard-operable tab list, and a separator that resizes it by dragging or arrow keys. */
export function ResultsPanel({ tab, onTab, counts, status, statusTone, children }: { tab: string; onTab: (tab: string) => void; counts: Partial<Record<string, number>>; status: string; statusTone: string; children: ReactNode }) {
  const [height, setHeight] = useState(DEFAULT)
  const drag = useRef<{ y: number; height: number } | null>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let stored = 0
    try { stored = Number(localStorage.getItem(KEY)) } catch { /* The default height is fine. */ }
    setHeight(stored >= MIN ? Math.min(stored, largest()) : initial())
  }, [])
  const resize = (next: number) => {
    const clamped = Math.round(Math.min(largest(), Math.max(MIN, next)))
    setHeight(clamped)
    try { localStorage.setItem(KEY, String(clamped)) } catch { /* Not remembered. */ }
  }
  // Keep the selected tab visible when it is chosen from elsewhere (for example after Run).
  useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [tab])

  const move = (event: React.KeyboardEvent) => {
    const index = RESULT_TABS.findIndex(([id]) => id === tab)
    const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? RESULT_TABS.length - 1 : null
    if (next === null) return
    event.preventDefault()
    const id = RESULT_TABS[(next + RESULT_TABS.length) % RESULT_TABS.length][0]
    onTab(id)
    list.current?.querySelector<HTMLElement>(`#result-tab-${id}`)?.focus()
  }

  return <section className="results-panel" aria-label="Project results" style={{ height }}>
    <div className="results-resizer" role="separator" aria-orientation="horizontal" aria-label="Resize results panel" aria-valuenow={height} aria-valuemin={MIN} tabIndex={0}
      title="Drag to resize, or use the up and down arrow keys. Double-click to reset."
      onPointerDown={event => { drag.current = { y: event.clientY, height }; event.currentTarget.setPointerCapture(event.pointerId) }}
      onPointerMove={event => { if (drag.current) resize(drag.current.height + drag.current.y - event.clientY) }}
      onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
      onDoubleClick={() => resize(initial())}
      onKeyDown={event => { if (event.key === 'ArrowUp') { event.preventDefault(); resize(height + STEP) } else if (event.key === 'ArrowDown') { event.preventDefault(); resize(height - STEP) } }} />
    <div className="results-bar">
      <div className="results-tabs" role="tablist" aria-label="Result views" ref={list} onKeyDown={move}>
        {RESULT_TABS.map(([id, label]) => <button type="button" role="tab" id={`result-tab-${id}`} aria-selected={tab === id} aria-controls="result-view" tabIndex={tab === id ? 0 : -1} key={id} onClick={() => onTab(id)}>{label}{!!counts[id] && <span className="count">{counts[id]}</span>}</button>)}
      </div>
      <span className={`run-status ${statusTone}`} role="status">{status}</span>
    </div>
    <div className="result-content" role="tabpanel" id="result-view" aria-labelledby={`result-tab-${tab}`} tabIndex={0}>{children}</div>
  </section>
}

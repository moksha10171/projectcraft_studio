'use client'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Download, FileCode2, Package, Shapes } from 'lucide-react'

export type ExportKind = 'bundle' | 'wokwi' | 'source'

/** Export choices: the full ProjectCraft bundle, a Wokwi diagram.json, or the open source file. */
export function ExportMenu({ disabled, wokwi, onExport }: { disabled: boolean; wokwi: boolean; onExport: (kind: ExportKind) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)')?.focus()
    const close = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const items = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') || [])]
        const at = items.indexOf(document.activeElement as HTMLButtonElement)
        items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
      }
    }
    document.addEventListener('pointerdown', close); document.addEventListener('focusin', close); document.addEventListener('keydown', keys)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('focusin', close); document.removeEventListener('keydown', keys) }
  }, [open])
  const choose = (kind: ExportKind) => { setOpen(false); trigger.current?.focus(); onExport(kind) }

  return <div className="export-menu" ref={root}>
    <button ref={trigger} type="button" aria-label="Export" aria-haspopup="menu" aria-expanded={open} disabled={disabled} title="Export the project" onClick={() => setOpen(!open)}><Download size={16} /><span>Export</span><ChevronDown size={14} className="chevron" /></button>
    {open && <div role="menu" aria-label="Export Formats" className="export-options">
      <button type="button" role="menuitem" onClick={() => choose('bundle')}><Package size={15} /><span><strong>ProjectCraft Bundle</strong><small>Source, circuit, notes and run records as JSON</small></span></button>
      <button type="button" role="menuitem" disabled={!wokwi} onClick={() => choose('wokwi')}><Shapes size={15} /><span><strong>Wokwi diagram.json</strong><small>{wokwi ? 'Open the circuit in Wokwi or wokwi-cli' : 'Arduino boards only: Wokwi has no Raspberry Pi 4'}</small></span></button>
      <button type="button" role="menuitem" onClick={() => choose('source')}><FileCode2 size={15} /><span><strong>Open File</strong><small>The file in the editor, for the Arduino IDE or a Pi</small></span></button>
    </div>}
  </div>
}

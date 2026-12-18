'use client'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Check } from 'lucide-react'

/**
 * A menu that opens from the composer: a popover above it on wide screens, a bottom sheet on phones.
 * Arrow keys, Home and End move between items; Escape, Tab or a press outside closes it.
 */
export function ComposerMenu({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const menu = useRef<HTMLDivElement>(null), id = useId()
  useEffect(() => {
    const items = menu.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)')
    const checked = menu.current?.querySelector<HTMLElement>('[role^=menuitem][aria-checked=true]:not(:disabled)')
    ;(checked || items?.[0])?.focus()
  }, [])
  const move = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
    if (event.key === 'Tab') { onClose(); return }
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)') || [])]
    if (!items.length) return
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = event.key === 'ArrowDown' ? (at + 1) % items.length : event.key === 'ArrowUp' ? (at - 1 + items.length) % items.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : -1
    if (next < 0) return
    event.preventDefault()
    items[next].focus()
  }
  return <div className="composer-menu-layer">
    <button type="button" className="composer-scrim" aria-label={`Close ${label}`} tabIndex={-1} onClick={onClose} />
    <div ref={menu} className="composer-menu" onKeyDown={move}>
      <span className="composer-menu-handle" aria-hidden="true" />
      <h2 id={id}>{label}</h2>
      <div role="menu" aria-labelledby={id}>{children}</div>
    </div>
  </div>
}

/** One row of a composer or Studio menu: an icon, a name, a short line under it and a check when chosen. */
export function MenuRow({ role, checked = false, icon, name, detail, disabled, onSelect }: { role: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox'; checked?: boolean; icon?: ReactNode; name: string; detail?: string; disabled?: boolean; onSelect: () => void }) {
  return <button type="button" role={role} aria-checked={role === 'menuitem' ? undefined : checked} disabled={disabled} className="composer-menu-row" tabIndex={-1} onClick={onSelect}>
    {icon && <span className="row-icon" aria-hidden="true">{icon}</span>}
    <span className="row-text"><strong>{name}</strong>{detail && <small>{detail}</small>}</span>
    <span className="row-check" aria-hidden="true">{checked && <Check size={18} />}</span>
  </button>
}

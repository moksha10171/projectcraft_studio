'use client'
import { useEffect, useState, type ReactNode } from 'react'

/**
 * A destructive action that needs a second press. The first press changes the button's label (announced to
 * screen readers through the accessible name); it reverts after a few seconds, on Escape or when focus leaves.
 */
export function ConfirmButton({ label, confirmLabel, icon, onConfirm, disabled, accessibleName, className = '' }: { className?: string; label: string; confirmLabel: string; icon?: ReactNode; onConfirm: () => void; disabled?: boolean; accessibleName?: string }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), 5000)
    return () => clearTimeout(timer)
  }, [armed])
  const name = accessibleName ? `${armed ? confirmLabel : label} ${accessibleName}` : undefined
  return <button type="button" className={`danger ${className} ${armed ? 'confirming' : ''}`} disabled={disabled} aria-label={name}
    onClick={() => { if (armed) { setArmed(false); onConfirm() } else setArmed(true) }}
    onBlur={() => setArmed(false)}
    onKeyDown={event => { if (event.key === 'Escape' && armed) { event.stopPropagation(); setArmed(false) } }}>
    {icon}{(armed ? confirmLabel : label)}
  </button>
}

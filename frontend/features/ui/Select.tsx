'use client'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import { filterOptions, groupOptions, moveHighlight, orderByGroup, typeAhead, type SelectOption } from './listNav'

export type { SelectOption } from './listNav'

interface SelectProps<V extends string> {
  value: V | ''
  options: SelectOption<V>[]
  onChange: (value: V) => void
  /** Names the control for screen readers when no visible label points at it. */
  'aria-label'?: string
  /** Lets a <label htmlFor> name the control. */
  id?: string
  placeholder?: string
  disabled?: boolean
  /** Shows a search box. On by default when there are more than eight options. */
  searchable?: boolean
  /** Drawn before the selected label, such as a board icon. */
  icon?: ReactNode
  className?: string
  /** Shown under the options when a search matches nothing. */
  emptyText?: string
}

const KEYS_THAT_MOVE = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp']
const POPUP_GAP = 4
const POPUP_MAX = 320

/**
 * The Studio's dropdown, used in place of the browser's own <select> so it looks and behaves the same everywhere.
 * Keys follow the select-only combobox pattern: arrows, Home and End move, Enter or Space picks, Escape closes,
 * and typing jumps to a matching option (or filters, when there is a search box).
 */
export function Select<V extends string>({ value, options, onChange, id, placeholder = 'Choose…', disabled, searchable, icon, className, emptyText = 'No matches', ...rest }: SelectProps<V>) {
  const autoId = useId()
  const triggerId = id ?? `select-${autoId}`
  const listId = `${triggerId}-list`
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(-1)
  const [place, setPlace] = useState<{ left: number; top: number; width: number; maxHeight: number; above: boolean } | null>(null)
  const withSearch = searchable ?? options.length > 8

  const shown = useMemo(() => orderByGroup(filterOptions(options, withSearch ? query : '')), [options, query, withSearch])
  const groups = useMemo(() => groupOptions(shown), [shown])
  const selected = options.find(option => option.value === value)

  const close = useCallback((focusTrigger = true) => {
    setOpen(false)
    setQuery('')
    if (focusTrigger) trigger.current?.focus()
  }, [])

  const openList = useCallback(() => {
    if (disabled) return
    setOpen(true)
    setQuery('')
  }, [disabled])

  // Start on the chosen option each time the list opens, and keep the highlight on a visible option while searching.
  useEffect(() => {
    if (!open) return
    const current = shown.findIndex(option => option.value === value)
    setHighlight(current >= 0 && !query ? current : moveHighlight(shown, -1, 'Home'))
  }, [open, shown, value, query])

  // The popup is fixed to the viewport so dialogs and scrolling panels can't clip it; it opens upward when there is more room above.
  const measure = useCallback(() => {
    const box = trigger.current?.getBoundingClientRect()
    if (!box) return
    const below = window.innerHeight - box.bottom - POPUP_GAP * 2
    const above = box.top - POPUP_GAP * 2
    const up = below < Math.min(POPUP_MAX, 200) && above > below
    const maxHeight = Math.max(120, Math.min(POPUP_MAX, up ? above : below))
    const width = Math.max(box.width, 180)
    const left = Math.min(Math.max(POPUP_GAP, box.left), window.innerWidth - width - POPUP_GAP)
    setPlace({ left, width, maxHeight, above: up, top: up ? box.top - POPUP_GAP : box.bottom + POPUP_GAP })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    measure()
    const onMove = () => measure()
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => { window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true) }
  }, [open, measure])

  useEffect(() => {
    if (!open) return
    ;(withSearch ? search.current : list.current)?.focus({ preventScroll: true })
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (!popup.current?.contains(target) && !trigger.current?.contains(target)) close(false)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [open, withSearch, close])

  useEffect(() => {
    if (!open || highlight < 0) return
    list.current?.querySelector<HTMLElement>(`[data-index="${highlight}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, highlight])

  const choose = (index: number) => {
    const option = shown[index]
    if (!option || option.disabled) return
    if (option.value !== value) onChange(option.value)
    close()
  }

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); openList() }
  }

  const onListKey = (event: KeyboardEvent<HTMLElement>) => {
    if (KEYS_THAT_MOVE.includes(event.key)) {
      event.preventDefault()
      setHighlight(current => moveHighlight(shown, current, event.key))
    } else if (event.key === 'Enter' || (event.key === ' ' && !withSearch)) {
      event.preventDefault()
      choose(highlight)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation() // Close only the list, not a dialog around it.
      close()
    } else if (event.key === 'Tab') {
      close(false)
    } else if (!withSearch && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + event.key, at: now }
      setHighlight(current => typeAhead(shown, current, typed.current.text))
    }
  }

  const activeId = highlight >= 0 ? `${listId}-${highlight}` : undefined

  return <div className={`select${className ? ` ${className}` : ''}`}>
    <button ref={trigger} type="button" id={triggerId} className="select-trigger" data-value={value ?? ''} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-label={rest['aria-label']} disabled={disabled} onClick={() => open ? close() : openList()} onKeyDown={onTriggerKey}>
      {icon}
      <span className={selected ? 'select-value' : 'select-value placeholder'}>{selected?.label ?? placeholder}</span>
      <ChevronDown size={15} aria-hidden="true" className="select-chevron" />
    </button>
    {open && place && createPortal(
      <div ref={popup} className="select-popup" data-above={place.above || undefined} style={{ left: place.left, width: place.width, maxHeight: place.maxHeight, ...(place.above ? { bottom: window.innerHeight - place.top } : { top: place.top }) }}>
        {withSearch && <label className="select-search"><Search size={14} aria-hidden="true" /><input ref={search} role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={activeId} aria-autocomplete="list" aria-label={`Search ${rest['aria-label'] ?? 'Options'}`} placeholder="Search" value={query} spellCheck={false} autoComplete="off" onChange={event => setQuery(event.target.value.replace(/^\s+/, '').replace(/\s{2,}/g, ' '))} onKeyDown={onListKey} /></label>}
        <div ref={list} id={listId} role="listbox" className="select-list" aria-label={rest['aria-label']} tabIndex={withSearch ? -1 : 0} aria-activedescendant={withSearch ? undefined : activeId} onKeyDown={withSearch ? undefined : onListKey}>
          {groups.map(({ group, items }, groupIndex) => {
            const body = items.map(({ option, index }) => <div key={option.value} id={`${listId}-${index}`} data-index={index} data-value={option.value} role="option" aria-selected={option.value === value} aria-disabled={option.disabled || undefined} className={`select-option${index === highlight ? ' active' : ''}`} onPointerMove={() => !option.disabled && setHighlight(index)} onClick={() => choose(index)}>
              <span>{option.label}</span>{option.value === value && <Check size={14} aria-hidden="true" />}
            </div>)
            return group ? <div key={group} role="group" aria-labelledby={`${listId}-g${groupIndex}`}><div id={`${listId}-g${groupIndex}`} className="select-group" role="presentation">{group}</div>{body}</div> : <div key="" role="presentation">{body}</div>
          })}
          {!shown.length && <div className="select-empty" role="presentation">{emptyText}</div>}
        </div>
      </div>,
      portalRoot(trigger.current),
    )}
  </div>
}

/** Render inside the nearest open modal dialog (the top layer) or the Studio root, so the popup keeps the Studio's colours and stays clickable. */
function portalRoot(from: HTMLElement | null): HTMLElement {
  return from?.closest<HTMLElement>('dialog[open]') ?? from?.closest<HTMLElement>('.workbench') ?? document.body
}

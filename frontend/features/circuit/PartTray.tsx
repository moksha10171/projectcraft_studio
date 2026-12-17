'use client'
import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { PART_CATEGORIES, searchParts, type PartCategory, type PartKind } from './parts'
import { PartIcon } from './PartIcon'

/** Dragged tiles carry this type so the canvas only accepts parts from the tray. */
export const PART_DRAG_TYPE = 'application/x-projectcraft-part'

/** The Add a Part tray: search, groups and one tile per part. Click a tile to place it, or drag it onto the board. */
export function PartTray({ full, onAdd, onClose }: { full: boolean; onAdd: (kind: PartKind) => void; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<PartCategory | 'All'>('All')
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => { search.current?.focus() }, [])
  const found = searchParts(query, category)
  const groups = PART_CATEGORIES.map(name => ({ name, parts: found.filter(part => part.category === name) })).filter(group => group.parts.length)

  return <div className="part-tray" role="dialog" aria-label="Add a Part" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}>
    <header><h3>Add a Part</h3><button type="button" className="icon-button" aria-label="Close Add a Part" onClick={onClose}><X size={15} /></button></header>
    <label className="tray-search"><Search size={14} aria-hidden="true" /><input ref={search} aria-label="Search Parts" placeholder="Search Parts" value={query} maxLength={40} spellCheck={false} autoComplete="off" onChange={event => setQuery(event.target.value.replace(/^\s+/, '').replace(/\s{2,}/g, ' '))} /></label>
    <div className="tray-filters" role="group" aria-label="Part Groups">{(['All', ...PART_CATEGORIES] as const).map(name => <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}</div>
    <div className="tray-groups">
      {groups.map(group => <section key={group.name} aria-label={group.name}><h4>{group.name}</h4><div className="tray-grid">
        {group.parts.map(part => <button key={part.kind} type="button" className="tray-tile" draggable={!full} disabled={full} title={full ? 'A circuit holds up to 50 parts' : `Add ${part.label}, or drag it onto the board`} onClick={() => onAdd(part.kind)} onDragStart={event => { event.dataTransfer.setData(PART_DRAG_TYPE, part.kind); event.dataTransfer.effectAllowed = 'copy' }}>
          <PartIcon kind={part.kind} size={17} /><span>{part.label}</span>
        </button>)}
      </div></section>)}
      {!groups.length && <p className="tray-empty">No parts match “{query.trim()}”.</p>}
    </div>
  </div>
}

'use client'
import { useState } from 'react'
import { Cable, Check, Eye, Info, Trash2, TriangleAlert, X } from 'lucide-react'
import type { Board, Circuit, Part } from '../project/types'
import { cleanName, nameError, typingName } from '@/lib/text'
import { Select, type SelectOption } from '../ui/Select'
import { connect, partPorts } from './graph'
import { partSimulation } from './parts'
import { PartIcon } from './PartIcon'
import { disconnect, terminalName, wiredTo } from './wiring'

/** What the side panel shows: a part (and maybe one of its pins), a board pin, the list of wires, or how the simulation works. */
export type DrawerView = { kind: 'part'; id: string; pin?: string } | { kind: 'pin'; terminal: string } | { kind: 'wires' } | { kind: 'info' }

interface Props {
  view: DrawerView
  circuit: Circuit
  board: Board
  terminals: string[]
  /** Why a display cannot work, by part id. */
  problems: Record<string, string | null | undefined>
  onChange: (circuit: Circuit) => void
  onView: (view: DrawerView | null) => void
  onAnnounce: (text: string) => void
}

export function CircuitDrawer({ view, circuit, board, terminals, problems, onChange, onView, onAnnounce }: Props) {
  const labels = Object.fromEntries(circuit.parts.map(part => [part.id, part.label]))
  const name = (terminal: string) => terminalName(terminal, labels)
  const part = view.kind === 'part' ? circuit.parts.find(p => p.id === view.id) : undefined
  const close = <button type="button" className="icon-button" aria-label="Close Panel" onClick={() => onView(null)}><X size={15} /></button>

  if (view.kind === 'wires') return <aside className="circuit-drawer" aria-label="Wires">
    <header><Cable size={16} aria-hidden="true" /><h3>Wires</h3>{close}</header>
    {circuit.nets.length ? <ul className="wire-list">{circuit.nets.map(net => <li key={net.id}>
      <button type="button" className="wire-row" onClick={() => onView(viewFor(net.terminals[0]))}>{net.terminals.map(name).join('  ↔  ')}</button>
      <button type="button" className="icon-button" aria-label={`Delete wire ${net.terminals.map(name).join(' to ')}`} onClick={() => { onChange({ ...circuit, nets: circuit.nets.filter(n => n.id !== net.id) }); onAnnounce('Wire deleted') }}><Trash2 size={14} /></button>
    </li>)}</ul> : <p className="drawer-empty">No wires yet. Drag from one pin to another to connect them.</p>}
  </aside>

  if (view.kind === 'info') return <aside className="circuit-drawer" aria-label="How Parts Are Simulated">
    <header><Info size={16} aria-hidden="true" /><h3>How Parts Are Simulated</h3>{close}</header>
    <ul className="sim-legend">
      <li><Check size={15} className="sim-on" aria-hidden="true" /><span><b>Simulated</b> parts react to your code when you press Run.</span></li>
      <li><Eye size={15} aria-hidden="true" /><span><b>Drawn Only</b> parts are shown for wiring but do not run on this board yet.</span></li>
      <li><Cable size={15} aria-hidden="true" /><span>The diagram groups pins for clarity. It is not the layout of the real header.</span></li>
    </ul>
    <p className="drawer-note">{board.mode === 'raspberry-pi' ? 'On the Raspberry Pi your Python runs in the browser and drives GPIO pins. Analog inputs and I2C screens are not simulated yet.' : board.id === 'uno' ? 'On the Uno your sketch runs in a real AVR emulator, so timing, PWM and I2C come from your code.' : `The ${board.name} builds here but does not run in the Studio. Switch to the Uno to simulate the circuit.`}</p>
    <p className="drawer-note">Select a part to read how it is simulated.</p>
  </aside>

  if (view.kind === 'pin') {
    const wired = wiredTo(circuit, view.terminal)
    return <aside className="circuit-drawer" aria-label={`Pin ${name(view.terminal)}`}>
      <header><span className="pin-badge">{name(view.terminal)}</span><h3>{board.name} Pin</h3>{close}</header>
      <WiredList terminal={view.terminal} wired={wired} name={name} circuit={circuit} onChange={onChange} onView={onView} onAnnounce={onAnnounce} />
      <ConnectForm key={view.terminal} fixed={[view.terminal]} terminals={terminals} name={name} circuit={circuit} onChange={onChange} onAnnounce={onAnnounce} />
    </aside>
  }

  if (!part) return null
  const sim = partSimulation(part.kind, board)
  const pins = partPorts[part.kind].map(port => `${part.id}:${port}`)
  return <aside className="circuit-drawer" aria-label={part.label}>
    <header><PartIcon kind={part.kind} size={17} /><h3>{part.label}</h3>{close}</header>
    <PartFields key={part.id} part={part} onRename={patch => onChange({ ...circuit, parts: circuit.parts.map(p => p.id === part.id ? { ...p, ...patch } : p) })} />
    <div className={`sim-status${sim.simulated ? ' on' : ''}`}>{sim.simulated ? <Check size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}<div><b>{sim.simulated ? 'Simulated' : 'Drawn Only'}</b><span>{sim.note}</span></div></div>
    {problems[part.id] && <div className="sim-status warn"><TriangleAlert size={15} aria-hidden="true" /><div><b>Check the Wiring</b><span>{problems[part.id]}</span></div></div>}
    <section className="drawer-section" aria-label="Pins"><h4>Pins</h4>
      <ul className="pin-list">{pins.map(terminal => {
        const wired = wiredTo(circuit, terminal), pin = terminal.split(':')[1]
        return <li key={terminal} className={view.pin === pin ? 'active' : undefined}>
          <button type="button" className="pin-row" aria-pressed={view.pin === pin} onClick={() => onView({ kind: 'part', id: part.id, pin: view.pin === pin ? undefined : pin })}><span className="pin-badge">{pin}</span><span className={wired.length ? 'pin-wired' : 'pin-free'}>{wired.length ? wired.map(name).join(', ') : 'Not connected'}</span></button>
          {wired.length > 0 && <button type="button" className="icon-button" aria-label={`Disconnect ${name(terminal)}`} onClick={() => { onChange(disconnect(circuit, terminal)); onAnnounce(`${name(terminal)} disconnected`) }}><X size={14} /></button>}
        </li>
      })}</ul>
    </section>
    <ConnectForm key={`${part.id}:${view.pin ?? ''}`} fixed={pins} start={view.pin ? `${part.id}:${view.pin}` : pins.find(t => !wiredTo(circuit, t).length)} terminals={terminals} name={name} circuit={circuit} onChange={onChange} onAnnounce={onAnnounce} />
    <button type="button" className="danger drawer-remove" onClick={() => { onChange({ parts: circuit.parts.filter(p => p.id !== part.id), nets: circuit.nets.map(n => ({ ...n, terminals: n.terminals.filter(t => !t.startsWith(part.id + ':')) })).filter(n => n.terminals.length >= 2) }); onView(null); onAnnounce(`${part.label} removed`) }}><Trash2 size={14} />Remove Part</button>
  </aside>
}

function viewFor(terminal: string): DrawerView {
  const [owner, pin] = terminal.split(':')
  return owner === 'board' ? { kind: 'pin', terminal } : { kind: 'part', id: owner, pin }
}

function WiredList({ terminal, wired, name, circuit, onChange, onView, onAnnounce }: { terminal: string; wired: string[]; name: (t: string) => string; circuit: Circuit; onChange: (c: Circuit) => void; onView: (v: DrawerView) => void; onAnnounce: (text: string) => void }) {
  return <section className="drawer-section" aria-label="Connected To"><h4>Connected To</h4>
    {wired.length ? <ul className="pin-list">{wired.map(other => <li key={other}>
      <button type="button" className="pin-row" onClick={() => onView(viewFor(other))}><span className="pin-wired">{name(other)}</span></button>
      <button type="button" className="icon-button" aria-label={`Disconnect ${name(other)} from ${name(terminal)}`} onClick={() => { onChange(disconnect(circuit, other)); onAnnounce(`${name(other)} disconnected`) }}><X size={14} /></button>
    </li>)}</ul> : <p className="drawer-empty">Not connected</p>}
  </section>
}

/** The typed way to wire: pick one of this part's (or pin's) terminals and any other terminal. */
function ConnectForm({ fixed, start, terminals, name, circuit, onChange, onAnnounce }: { fixed: string[]; start?: string; terminals: string[]; name: (t: string) => string; circuit: Circuit; onChange: (c: Circuit) => void; onAnnounce: (text: string) => void }) {
  const [from, setFrom] = useState(start ?? fixed[0])
  const [to, setTo] = useState('')
  const option = (t: string): SelectOption => { const [owner, pin] = t.split(':'); return { value: t, label: owner === 'board' ? pin : name(t), group: owner === 'board' ? 'Board' : name(t).split(' · ')[0] } }
  const targets = terminals.filter(t => !fixed.includes(t) && !wiredTo(circuit, from).includes(t)).map(option)
  return <form className="drawer-section connect-form" onSubmit={event => { event.preventDefault(); if (!to) return; onChange(connect(circuit, from, to)); onAnnounce(`Connected ${name(from)} to ${name(to)}`); setTo('') }}>
    <h4>Connect by Pin</h4>
    <div className="connect-fields">
      {fixed.length > 1 && <Select aria-label="From Pin" value={from} options={fixed.map(t => ({ value: t, label: t.split(':')[1] }))} onChange={value => { setFrom(value); setTo('') }} />}
      <Select aria-label={`Connect ${name(from)} To`} value={to} placeholder="Choose a Pin" options={targets} onChange={setTo} />
    </div>
    <button type="submit" className="secondary" disabled={!to}>Connect</button>
  </form>
}

/** Parts whose Value is read by people or by the simulation (a screen's I2C address). A sensor's reading is set with its slider instead. */
const VALUE_KINDS = new Set<Part['kind']>(['resistor', 'potentiometer', 'servo', 'lcd', 'oled', 'bme280', 'relay'])

/** Name and value, cleaned as you type: no leading or doubled spaces, trimmed when you leave the field. */
function PartFields({ part, onRename }: { part: Part; onRename: (patch: Partial<Pick<Part, 'label' | 'value'>>) => void }) {
  const [label, setLabel] = useState(part.label)
  const [value, setValue] = useState(part.value)
  const problem = nameError(label, 'Name')
  const hasValue = VALUE_KINDS.has(part.kind)
  return <div className="drawer-fields">
    <label className="field"><span>Name</span><input value={label} maxLength={40} spellCheck={false} aria-invalid={!!problem} aria-describedby={problem ? `${part.id}-name-error` : undefined} onChange={event => setLabel(typingName(event.target.value))} onBlur={() => { const clean = cleanName(label); if (nameError(clean, 'Name')) { setLabel(part.label); return } setLabel(clean); if (clean !== part.label) onRename({ label: clean }) }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
    {problem && <p id={`${part.id}-name-error`} className="field-error">{problem}</p>}
    {hasValue && <label className="field"><span>Value</span><input value={value} maxLength={40} spellCheck={false} onChange={event => setValue(typingName(event.target.value))} onBlur={() => { const clean = cleanName(value); setValue(clean); if (clean !== part.value) onRename({ value: clean }) }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>}
  </div>
}

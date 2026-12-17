'use client'
import { useMemo, useRef, useState } from 'react'
import { Minus, Plus, Scan, Trash2, Cable, Volume2, VolumeX } from 'lucide-react'
import type { Board, Circuit, Part } from '../project/types'
import { connect, displayWiring, ledDrives, sensorSupplies, signalDrives } from './graph'
import { isSensor, motionSeen, readingOf, SENSORS, sensorReading, sliderOf, type SliderSensor } from './sensors'
import { BOARD_LEFT, BOARD_RIGHT, BOARD_TOP, boardBottom, fitView, netRoles, terminalPositions as layoutTerminals, wirePath } from './layout'
import { BuzzerBadge, DisplayScreen, ServoBadge, displayStatus, sensorStatus, signalStatus } from './PartVisuals'
import type { DisplayState } from '../execution/i2c'
import { useBuzzerSound } from './useBuzzerSound'
import type { Timing } from '../execution/pulses'
import { Select } from '../ui/Select'

interface Props { circuit: Circuit; board: Board; states: Record<string, number>; levels: Record<string, number>; timing: Timing; timeUs: number; onChange: (circuit: Circuit) => void; onButton: (id: string, pressed: boolean) => void; /** Each part's live control by id: a potentiometer's position (0–1), a sensor's reading (lux, °C). */ controls: Record<string, number>; onControl: (id: string, value: number) => void; running: boolean; displays?: Record<string, DisplayState> }
const NEW_PARTS: Record<Part['kind'], { label: string; value: string }> = { button: { label: 'Push Button', value: '' }, resistor: { label: 'Resistor', value: '330 Ω' }, led: { label: 'LED', value: '' }, potentiometer: { label: 'Potentiometer', value: '10 kΩ' }, servo: { label: 'Servo', value: 'SG90' }, buzzer: { label: 'Passive Buzzer', value: '' }, lcd: { label: 'LCD 16x2', value: '0x27' }, oled: { label: 'OLED 128x64', value: '0x3C' }, light: { label: 'Light Sensor', value: '500 lux' }, temperature: { label: 'Temperature Sensor', value: '24 °C' }, motion: { label: 'Motion Sensor', value: '' }, distance: { label: 'Distance Sensor', value: '400 cm' } }
const KIND_LABELS: Record<Part['kind'], string> = { button: 'Button', resistor: 'Resistor', led: 'LED', potentiometer: 'Potentiometer', servo: 'Servo', buzzer: 'Buzzer', lcd: 'LCD', oled: 'OLED', light: 'Light Sensor', temperature: 'Temperature Sensor', motion: 'Motion Sensor', distance: 'Distance Sensor' }
export function CircuitCanvas({ circuit, board, states, levels, timing, timeUs, onChange, onButton, controls, onControl, running, displays = {} }: Props) {
  const [selected, setSelected] = useState('board:D13')
  const [from, setFrom] = useState('board:D2'), [to, setTo] = useState('board:GND')
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ id: string; x: number; y: number; baseX: number; baseY: number } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const pinNames = board.pins
  const drives = useMemo(() => ledDrives(circuit), [circuit])
  /** Share of time an LED is on (0–1) from its driving pin's measured duty, or null when not driven. */
  const glow = (id: string) => { const drive = drives[id], level = drive && running ? levels[drive.pin] : undefined; return level === undefined ? null : drive.activeLow ? 1 - level : level }
  const signals = useMemo(() => signalDrives(circuit), [circuit])
  const screens = useMemo(() => displayWiring(circuit, board.id), [circuit, board.id])
  const supplies = useMemo(() => sensorSupplies(circuit), [circuit])
  const status = Object.fromEntries(circuit.parts.map(part => [part.id, isSensor(part.kind) ? sensorStatus(part, supplies[part.id], controls) : screens[part.id] ? displayStatus(displays[part.id], screens[part.id].problem, running) : signalStatus(part, signals[part.id], timing, timeUs, running)]))
  const [sound, setSound] = useState(false)
  const audible = circuit.parts.map(part => part.kind === 'buzzer' ? status[part.id]?.frequency ?? null : null).find(f => f !== null) ?? null
  useBuzzerSound(sound && running ? audible : null)
  const terminalPositions = layoutTerminals(pinNames, circuit.parts)
  const bottom = boardBottom(pinNames.length)
  const roles = netRoles(circuit.nets)
  // Fit the view to the content, but hold it still while something is being dragged.
  const [dragging, setDragging] = useState(false)
  const viewKey = `${pinNames.length}|${circuit.parts.map(p => `${p.id}:${p.x}:${p.y}`).join('|')}`
  const [fitted, setFitted] = useState(() => ({ key: viewKey, view: fitView(pinNames.length, circuit) }))
  if (!dragging && fitted.key !== viewKey) setFitted({ key: viewKey, view: fitView(pinNames.length, circuit) })
  const view = fitted.view
  const terminals = Object.keys(terminalPositions)
  const partNames = Object.fromEntries(circuit.parts.map(part => [part.id, part.label]))
  const terminalOptions = terminals.map(t => { const [owner, pin] = t.split(':'); return owner === 'board' ? { value: t, label: pin, group: board.name } : { value: t, label: `${partNames[owner] ?? owner} · ${pin}`, group: partNames[owner] ?? owner } })
  const selectedNet = circuit.nets.find(n => n.terminals.includes(selected))
  const connected = new Set(selectedNet?.terminals || [selected])
  const addPart = (kind: Part['kind']) => {
    const id = `${kind}_${Date.now().toString(36)}`
    onChange({ ...circuit, parts: [...circuit.parts, { id, kind, label: NEW_PARTS[kind].label, value: NEW_PARTS[kind].value, x: 460 + (circuit.parts.length % 2) * 150, y: 100 + Math.floor(circuit.parts.length / 2) * 150 }] })
  }
  const point = (event: React.PointerEvent) => {
    const matrix = svg.current?.getScreenCTM()?.inverse()
    if (!matrix) return { x: 0, y: 0 }
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
    return { x: p.x / zoom, y: p.y / zoom }
  }
  return <div className="circuit-workspace">
    <div className="canvas-tools"><span className="eyebrow">Connections</span><div className="button-group">
      <button title="Zoom Out" aria-label="Zoom Out" onClick={() => setZoom(z => Math.max(.4, z - .15))}><Minus size={15} /></button>
      <span>{Math.round(zoom * 100)}%</span>
      <button title="Zoom In" aria-label="Zoom In" onClick={() => setZoom(z => Math.min(2, z + .15))}><Plus size={15} /></button>
      <button title="Fit to View: reset zoom and position" aria-label="Fit to View" onClick={() => { setZoom(1); setOffset({ x: 0, y: 0 }); setFitted({ key: viewKey, view: fitView(pinNames.length, circuit) }) }}><Scan size={15} /></button>
    </div></div>
    <svg ref={svg} className="circuit-canvas" viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} aria-label={`${board.name} circuit diagram`} onPointerMove={event => {
      if (!drag.current) return
      const current = drag.current, p = point(event)
      if (current.id === 'pan') setOffset({ x: current.baseX + p.x - current.x, y: current.baseY + p.y - current.y })
      else onChange({ ...circuit, parts: circuit.parts.map(part => part.id === current.id ? { ...part, x: Math.round(Math.max(0, Math.min(3800, current.baseX + p.x - current.x))), y: Math.round(Math.max(0, Math.min(3800, current.baseY + p.y - current.y))) } : part) })
    }} onPointerUp={() => { drag.current = null; setDragging(false) }} onPointerCancel={() => { drag.current = null; setDragging(false) }}>
      <defs><filter id="led-bloom" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="3" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter><pattern id="circuit-dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="currentColor" /></pattern></defs>
      <rect x="-3000" y="-3000" width="9000" height="9000" fill="url(#circuit-dots)" className="canvas-dots" onPointerDown={event => { const p = point(event); setDragging(true); drag.current = { id: 'pan', ...p, baseX: offset.x, baseY: offset.y }; event.currentTarget.setPointerCapture(event.pointerId) }} />
      <g transform={`scale(${zoom}) translate(${offset.x} ${offset.y})`}>
        {circuit.nets.flatMap((net, lane) => net.terminals.slice(1).map(terminal => {
          const a = terminalPositions[net.terminals[0]], b = terminalPositions[terminal]
          if (!a || !b) return null
          return <path key={net.id + terminal} d={wirePath(a, b, lane)} fill="none" className={`net-path ${roles[net.id]}${selectedNet?.id === net.id ? ' selected' : ''}`} onClick={() => setSelected(terminal)}><title>{net.label || net.id}</title></path>
        }))}
        <g><rect x={BOARD_LEFT} y={BOARD_TOP} width={BOARD_RIGHT - BOARD_LEFT} height={bottom - BOARD_TOP} rx="18" className="board-body" /><rect x="159" y="44" width="52" height="24" rx="4" className="board-usb" />
          <text x="185" y="112" textAnchor="middle" className="board-brand">PROJECTCRAFT</text><text x="185" y="140" textAnchor="middle" className="board-name">{board.id === 'uno' ? 'UNO' : board.id.toUpperCase()}</text>
          <rect x="157" y="160" width="56" height="130" rx="4" className="board-chip" /><text x="185" y="229" textAnchor="middle" className="chip-label" transform="rotate(-90 185 229)">{board.id === 'uno' ? 'ATmega328P' : board.id === 'pi4' ? 'BCM' : 'AVR'}</text>
          {board.id === 'uno' && <><circle cx="160" cy={bottom - 22} r="6" className="led-unlit" /><circle cx="160" cy={bottom - 22} r="6" className="led-lit" opacity={running ? levels.D13 ?? states.D13 ?? 0 : 0} /><text x="172" y={bottom - 18} className="board-led-label">L · D13</text></>}
        </g>
        {circuit.parts.map(part => {
          const level = glow(part.id), live = status[part.id]
          const shown = live?.text ?? (level !== null ? `${drives[part.id].pin} · ${Math.round(level * 100)} % on` : part.value || part.kind)
          // The accessible name starts with the visible text, then says what the part is doing.
          const doing = live?.description ?? (level !== null ? `On ${Math.round(level * 100)} % of the time, driven by ${drives[part.id].pin}` : '')
          return <g key={part.id} className="circuit-part" tabIndex={0} role="button" aria-label={`${part.label} ${shown}.${doing ? ` ${doing}.` : ''} Move with arrow keys`} onKeyDown={event => {
          if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
          event.preventDefault()
          onChange({ ...circuit, parts: circuit.parts.map(p => p.id === part.id ? { ...p, x: Math.max(0, p.x + (event.key === 'ArrowRight' ? 10 : event.key === 'ArrowLeft' ? -10 : 0)), y: Math.max(0, p.y + (event.key === 'ArrowDown' ? 10 : event.key === 'ArrowUp' ? -10 : 0)) } : p) })
        }} onPointerDown={event => { if ((event.target as Element).closest('[data-terminal]')) return; const p = point(event); drag.current = { id: part.id, ...p, baseX: part.x, baseY: part.y }; setDragging(true); event.currentTarget.setPointerCapture(event.pointerId) }}>
          <rect x={part.x} y={part.y} width="100" height="64" rx="10" className="part-body" />
          {screens[part.id] ? <><text x={part.x + 50} y={part.y + 13} textAnchor="middle" className="part-label">{part.label}</text><DisplayScreen x={part.x + 6} y={part.y + (part.kind === 'lcd' ? 24 : 18)} kind={screens[part.id].kind} height={screens[part.id].height} state={displays[part.id]} /></>
            : <><text x={part.x + 50} y={part.y + 20} textAnchor="middle" className="part-label">{part.label}</text>{' '}<text x={part.x + 50} y={part.y + 38} textAnchor="middle" className="part-value">{shown}</text></>}
          {part.kind === 'servo' && <ServoBadge x={part.x + 100} y={part.y} angle={status[part.id]?.angle} />}
          {part.kind === 'buzzer' && <BuzzerBadge x={part.x + 100} y={part.y} active={status[part.id]?.frequency != null} />}
          {part.kind === 'led' && <g aria-hidden="true"><circle cx={part.x + 86} cy={part.y + 14} r="7" className="led-lens" />{(glow(part.id) ?? 0) > 0 && <circle cx={part.x + 86} cy={part.y + 14} r="7" className="led-glow" opacity={0.25 + 0.75 * glow(part.id)!} filter="url(#led-bloom)" />}</g>}
        </g> })}
        {terminals.map(terminal => { const p = terminalPositions[terminal], label = terminal.split(':')[1], isBoard = terminal.startsWith('board:'), isRight = p.x === BOARD_RIGHT; return <g key={terminal} role="button" tabIndex={0} data-terminal={terminal} aria-label={`Inspect terminal ${terminal}`} className="terminal" onClick={() => setSelected(terminal)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(terminal) } }}>
          <circle cx={p.x} cy={p.y} r={connected.has(terminal) ? 5 : 4} className={connected.has(terminal) ? 'terminal-dot selected' : 'terminal-dot'} />
          <text x={p.x + (isBoard ? isRight ? -10 : 10 : 0)} y={p.y + (isBoard ? 4 : -7)} textAnchor={isBoard ? isRight ? 'end' : 'start' : 'middle'} className={isBoard ? 'board-pin-label' : 'port-label'}>{label}</text>
        </g> })}
      </g>
    </svg>
    {circuit.parts.length > 0 && <div className="part-controls" role="group" aria-label="Part controls">
      {circuit.parts.map(part => <div className="part-actions" key={part.id}><span>{part.label}</span>{part.kind === 'potentiometer' && <label className="pot-slider"><span className="sr-only">{part.label} wiper position</span><input type="range" min="0" max="100" step="1" value={Math.round((controls[part.id] ?? 0.5) * 100)} onChange={e => onControl(part.id, Number(e.target.value) / 100)} aria-valuetext={`${Math.round((controls[part.id] ?? 0.5) * 100)} percent toward terminal 2`} /><output>{Math.round((controls[part.id] ?? 0.5) * 100)} %</output></label>}{(part.kind === 'light' || part.kind === 'temperature' || part.kind === 'distance') && <SensorSlider part={part} kind={part.kind} reading={sensorReading(part, controls)} onChange={value => onControl(part.id, value)} />}{part.kind === 'motion' && (() => { const seen = motionSeen(sensorReading(part, controls)); return <button aria-pressed={seen} onClick={() => onControl(part.id, seen ? 0 : 1)}>Motion {seen ? 'On' : 'Off'}</button> })()}{part.kind === 'button' && <button disabled={!running} title={running ? undefined : 'Press Run to use the button'} onPointerDown={() => onButton(part.id, true)} onPointerUp={() => onButton(part.id, false)} onPointerLeave={() => onButton(part.id, false)} onKeyDown={e => { if (e.code === 'Space') { e.preventDefault(); onButton(part.id, true) } }} onKeyUp={e => { if (e.code === 'Space') onButton(part.id, false) }} onBlur={() => onButton(part.id, false)}>Hold Button</button>}{part.kind === 'buzzer' && <button aria-pressed={sound} onClick={() => setSound(on => !on)}>{sound ? <Volume2 size={13} /> : <VolumeX size={13} />}Sound {sound ? 'On' : 'Off'}</button>}<button aria-label={`Remove ${part.label}`} onClick={() => onChange({ parts: circuit.parts.filter(p => p.id !== part.id), nets: circuit.nets.map(n => ({ ...n, terminals: n.terminals.filter(t => !t.startsWith(part.id + ':')) })).filter(n => n.terminals.length >= 2) })}><Trash2 size={13} /></button>{screens[part.id]?.problem && <span className="part-note">{screens[part.id].problem}</span>}</div>)}
    </div>}
    <div className="part-palette"><span>Add a Part</span>{(['button', 'resistor', 'led', 'potentiometer', 'servo', 'buzzer', 'lcd', 'oled', 'light', 'temperature', 'motion', 'distance'] as const).map(kind => <button key={kind} onClick={() => addPart(kind)} disabled={circuit.parts.length >= 50}><Plus size={13} />{KIND_LABELS[kind]}</button>)}</div>
    <div className="terminal-inspector"><div><Cable size={15} /><strong>{selected}</strong><span>{selectedNet ? selectedNet.label || selectedNet.id : 'Not connected'}</span></div>
      {selectedNet && <p>{selectedNet.terminals.join(' ↔ ')}</p>}
      <form className="connect-form" onSubmit={event => { event.preventDefault(); onChange(connect(circuit, from, to)) }}>
        <Select id="from-terminal" aria-label="From Terminal" value={from} options={terminalOptions} onChange={setFrom} />
        <span aria-hidden="true">→</span><Select id="to-terminal" aria-label="To Terminal" value={to} options={terminalOptions} onChange={setTo} /><button className="small-button" disabled={!terminals.includes(from) || !terminals.includes(to) || from === to}>Connect</button>
      </form>
      {circuit.nets.length > 0 && <details><summary>Connection Table · {circuit.nets.length} Nets</summary><ul className="net-list">{circuit.nets.map(net => <li key={net.id}><button onClick={() => setSelected(net.terminals[0])}>{net.label || net.id}: {net.terminals.join(' ↔ ')}</button><button aria-label={`Delete connection ${net.label || net.id}`} onClick={() => onChange({ ...circuit, nets: circuit.nets.filter(n => n.id !== net.id) })}><Trash2 size={13} /></button></li>)}</ul></details>}
      <p className="muted-note">Logical terminal diagram, not physical header placement. Servo angle and buzzer pitch come from the driving pin&apos;s pulse timing; motor load and loudness are not modelled. Emulated inputs: push buttons and potentiometers whose ends are tied to 5V/GND (an ideal voltage divider; 0 % = terminal 1, 100 % = terminal 2). Light, temperature and motion sensors follow Wokwi&apos;s photoresistor, NTC and PIR modules: set the reading with the slider or the Motion switch, and wire VCC to 5V or 3V3 and GND to GND for the output to read. A motion sensor&apos;s OUT stays high while Motion is on; a real module holds it for its delay time after the last movement. A distance sensor follows Wokwi&apos;s HC-SR04: a pulse of at least 10 µs on TRIG makes ECHO go high for 58 µs per centimetre set on its slider; wire TRIG and ECHO to digital pins. A connected LED lights by the share of time its pin is on (PWM duty, measured each frame); current, forward voltage and loading are not calculated. LCD and OLED modules on A4 (SDA) and A5 (SCL) show what the Uno sends them over I2C; put the module&apos;s address in its value if it is not 0x27 (LCD) or 0x3C (OLED).</p>
    </div>
  </div>
}

/** Sets a sensor's reading while the sketch runs: light on a log scale from 0.1 to 100,000 lux, temperature from −24 to 80 °C, distance from 2 to 400 cm. */
const SLIDER_NAMES: Record<SliderSensor, string> = { light: 'light level', temperature: 'temperature', distance: 'distance to the object' }
function SensorSlider({ part, kind, reading, onChange }: { part: Part; kind: SliderSensor; reading: number; onChange: (value: number) => void }) {
  const text = SENSORS[kind].describe(reading)
  return <label className="pot-slider sensor-slider"><span className="sr-only">{part.label} {SLIDER_NAMES[kind]}</span><input type="range" min="0" max="1000" step="1" value={sliderOf(kind, reading)} onChange={e => onChange(readingOf(kind, Number(e.target.value)))} aria-valuetext={text} /><output>{text}</output></label>
}

'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Cable, Info, Minus, Plus, RotateCcw, RotateCw, Scan, Volume2, VolumeX } from 'lucide-react'
import type { Board, Circuit, Part } from '../project/types'
import { busSensorWiring, connect, displayWiring, ledDrives, sensorSupplies, signalDrives } from './graph'
import { describeHumidity, humidityKey, humidityOf, humidityReading, humiditySlider, isClimate, isModule, isSensor, MODULES, motionSeen, readingOf, SENSORS, sensorReading, sliderOf, type ClimateKind, type ModuleKind, type SliderSensor } from './sensors'
import { encoderSteps, stickOf, verticalKey } from './controls'
import { BUS_SENSORS, busReadingOf, busReadings, busSlider, isBusSensor, quantityKey, type Quantity } from './bus-sensors'
import { BOARD_LEFT, BOARD_RIGHT, BOARD_TOP, boardBottom, fitView, netRoles, terminalPositions as layoutTerminals, wirePath, zoomAbout, type Point } from './layout'
import { BuzzerBadge, DisplayScreen, ServoBadge, busStatus, displayStatus, handStatus, relayStatus, sensorStatus, signalStatus } from './PartVisuals'
import type { DisplayState } from '../execution/i2c'
import { useBuzzerSound } from './useBuzzerSound'
import type { Timing } from '../execution/pulses'
import { CircuitDrawer, type DrawerView } from './CircuitDrawer'
import { PART_DRAG_TYPE, PartTray } from './PartTray'
import { newPart, type PartKind } from './parts'
import { nearestTerminal, removePart, removeWire, terminalName } from './wiring'
import { PartGlyph } from './PartIcon'

interface Props { circuit: Circuit; board: Board; states: Record<string, number>; levels: Record<string, number>; timing: Timing; timeUs: number; onChange: (circuit: Circuit) => void; onButton: (id: string, pressed: boolean) => void; /** Each part's live control by id: a potentiometer's position (0–1), a sensor's reading (lux, °C). */ controls: Record<string, number>; onControl: (id: string, value: number) => void; running: boolean; displays?: Record<string, DisplayState> }
/** How close, in diagram units, a dragged wire must come to a pin to snap onto it. */
const SNAP = 16
const CONTROLLED: Part['kind'][] = ['potentiometer', 'joystick', 'encoder', 'light', 'temperature', 'distance', 'dht11', 'dht22', 'bme280', 'mpu6050', 'gas', 'flame', 'sound', 'soil', 'rain', 'motion', 'button', 'buzzer']

export function CircuitCanvas({ circuit, board, states, levels, timing, timeUs, onChange, onButton, controls, onControl, running, displays = {} }: Props) {
  const [drawer, setDrawer] = useState<DrawerView | null>(null)
  const [tray, setTray] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ id: string; x: number; y: number; baseX: number; baseY: number; moved: boolean } | null>(null)
  /** A wire being drawn from a pin: where the pointer is (diagram units) and the pin it would snap to. */
  const [wire, setWire] = useState<{ from: string; at: { x: number; y: number }; target: string | null; moved: boolean } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const pinNames = board.pins
  const drives = useMemo(() => ledDrives(circuit), [circuit])
  /** Share of time an LED is on (0–1) from its driving pin's measured duty, or null when not driven. */
  const glow = (id: string) => { const drive = drives[id], level = drive && running ? levels[drive.pin] : undefined; return level === undefined ? null : drive.activeLow ? 1 - level : level }
  const signals = useMemo(() => signalDrives(circuit), [circuit])
  const screens = useMemo(() => displayWiring(circuit, board.id), [circuit, board.id])
  const supplies = useMemo(() => sensorSupplies(circuit), [circuit])
  const probes = useMemo(() => busSensorWiring(circuit, board.id), [circuit, board.id])
  const status = Object.fromEntries(circuit.parts.map(part => [part.id, isSensor(part.kind) ? sensorStatus(part, supplies[part.id], controls) : probes[part.id] ? busStatus(part, probes[part.id], controls) : screens[part.id] ? displayStatus(displays[part.id], screens[part.id].problem, running) : part.kind === 'relay' ? relayStatus(part, signals[part.id], signals[part.id] ? levels[signals[part.id].pin] : undefined, running) : handStatus(part, controls) ?? signalStatus(part, signals[part.id], timing, timeUs, running)]))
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
  const labels = Object.fromEntries(circuit.parts.map(part => [part.id, part.label]))
  // A drawer for a part or pin that no longer exists (removed, or the board changed) closes by itself.
  const shownDrawer = drawer && ((drawer.kind === 'part' && !labels[drawer.id]) || (drawer.kind === 'pin' && !terminalPositions[drawer.terminal])) ? null : drawer
  const focusTerminal = shownDrawer?.kind === 'pin' ? shownDrawer.terminal : shownDrawer?.kind === 'part' && shownDrawer.pin ? `${shownDrawer.id}:${shownDrawer.pin}` : null
  const selectedNet = focusTerminal ? circuit.nets.find(n => n.terminals.includes(focusTerminal)) : undefined
  const connected = new Set(selectedNet?.terminals || (focusTerminal ? [focusTerminal] : []))
  const selectedPart = shownDrawer?.kind === 'part' ? shownDrawer.id : null
  const full = circuit.parts.length >= 50
  const announce = (text: string) => setAnnouncement(text)
  const select = (terminal: string) => { const [owner, pin] = terminal.split(':'); setDrawer(owner === 'board' ? { kind: 'pin', terminal } : { kind: 'part', id: owner, pin }); setTray(false) }

  const addPart = (kind: PartKind, at?: { x: number; y: number }) => {
    if (full) return
    const part = newPart(kind, circuit.parts, at)
    onChange({ ...circuit, parts: [...circuit.parts, part] })
    setDrawer({ kind: 'part', id: part.id })
    setTray(false)
    announce(`${part.label} added. Drag from its pins to wire it.`)
  }
  /** View units (the svg's viewBox, before zoom and pan) under a screen point. */
  const viewPoint = (clientX: number, clientY: number): Point => {
    const matrix = svg.current?.getScreenCTM()?.inverse()
    if (!matrix) return { x: 0, y: 0 }
    const p = new DOMPoint(clientX, clientY).matrixTransform(matrix)
    return { x: p.x, y: p.y }
  }
  /** Diagram units (before zoom and pan) under a screen point. */
  const toDiagram = (clientX: number, clientY: number) => { const p = viewPoint(clientX, clientY); return { x: p.x / zoom - offset.x, y: p.y / zoom - offset.y } }
  /** Zooms keeping the anchor (view units) still; the toolbar and keys anchor on the middle of the view. */
  const zoomTo = (next: number, anchor: Point = { x: view.x + view.width / 2, y: view.y + view.height / 2 }) => { const z = zoomAbout(zoom, offset, anchor, next); setZoom(z.zoom); setOffset(z.offset) }
  // Ctrl or ⌘ with the wheel, and a trackpad pinch (sent as a wheel with Ctrl), zooms about the pointer. The listener is not passive so the page does not zoom too.
  useEffect(() => {
    const element = svg.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const delta = Math.max(-50, Math.min(50, event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY))
      zoomTo(zoom * Math.exp(-delta * 0.01), viewPoint(event.clientX, event.clientY))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  })
  /** Delete or Backspace on the canvas: the focused part, else the selected wire, else the selected part. Focus goes back to the canvas. */
  const removeSelection = (target: Element) => {
    const focused = target.closest('.circuit-part')?.getAttribute('data-part'), id = focused ?? (selectedNet ? null : selectedPart)
    if (id) { const part = circuit.parts.find(p => p.id === id); if (!part) return false; onChange(removePart(circuit, id)); announce(`${part.label} removed`) }
    else if (selectedNet) { onChange(removeWire(circuit, selectedNet.id)); announce('Wire deleted') }
    else return false
    setDrawer(null)
    svg.current?.focus({ preventScroll: true })
    return true
  }
  const point = (event: React.PointerEvent) => { const p = toDiagram(event.clientX, event.clientY); return { x: p.x + offset.x, y: p.y + offset.y } }
  const endDrag = () => { drag.current = null; setDragging(false) }
  const finishWire = () => {
    if (!wire) return
    if (wire.target) { onChange(connect(circuit, wire.from, wire.target)); announce(`Connected ${terminalName(wire.from, labels)} to ${terminalName(wire.target, labels)}`); select(wire.from) }
    else if (!wire.moved) select(wire.from)
    setWire(null); setDragging(false)
  }

  return <div className="circuit-workspace">
    <div className="canvas-area" onKeyDown={event => {
      if (event.key === 'Escape') { if (wire) setWire(null); else if (tray) setTray(false); else if (shownDrawer) setDrawer(null); else return; event.stopPropagation(); return }
      // The rest only while the canvas itself has focus, so typing in a field or the tray never zooms or deletes.
      const target = event.target as Element
      if (!svg.current?.contains(target) || event.ctrlKey || event.metaKey || event.altKey || wire) return
      if (event.key === '+' || event.key === '=') zoomTo(zoom + .15)
      else if (event.key === '-' || event.key === '_') zoomTo(zoom - .15)
      else if (event.key !== 'Delete' && event.key !== 'Backspace') return
      else if (!removeSelection(target)) return
      event.preventDefault()
    }} onDragOver={event => { if (event.dataTransfer.types.includes(PART_DRAG_TYPE)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }} onDrop={event => { const kind = event.dataTransfer.getData(PART_DRAG_TYPE) as PartKind; if (!kind) return; event.preventDefault(); addPart(kind, toDiagram(event.clientX, event.clientY)) }}>
      <svg ref={svg} tabIndex={-1} className={`circuit-canvas${wire ? ' wiring' : ''}`} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} aria-label={`${board.name} circuit diagram`} onPointerMove={event => {
        if (wire) {
          const at = toDiagram(event.clientX, event.clientY), start = terminalPositions[wire.from]
          setWire({ ...wire, at, target: nearestTerminal(terminalPositions, at, SNAP / zoom, wire.from), moved: wire.moved || Math.hypot(at.x - start.x, at.y - start.y) > 4 })
          return
        }
        if (!drag.current) return
        const current = drag.current, p = point(event)
        if (Math.abs(p.x - current.x) + Math.abs(p.y - current.y) > 3) current.moved = true
        if (current.id === 'pan') setOffset({ x: current.baseX + p.x - current.x, y: current.baseY + p.y - current.y })
        else if (current.moved) onChange({ ...circuit, parts: circuit.parts.map(part => part.id === current.id ? { ...part, x: Math.round(Math.max(0, Math.min(3800, current.baseX + p.x - current.x))), y: Math.round(Math.max(0, Math.min(3800, current.baseY + p.y - current.y))) } : part) })
      }} onPointerUp={() => {
        if (wire) { finishWire(); return }
        const current = drag.current
        if (current && !current.moved) { if (current.id === 'pan') setDrawer(null); else { setDrawer({ kind: 'part', id: current.id }); setTray(false) } }
        endDrag()
      }} onPointerCancel={() => { setWire(null); endDrag() }}>
        <defs><filter id="led-bloom" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="3" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter><pattern id="circuit-dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="currentColor" /></pattern></defs>
        <rect x="-3000" y="-3000" width="9000" height="9000" fill="url(#circuit-dots)" className="canvas-dots" onPointerDown={event => { const p = point(event); setDragging(true); drag.current = { id: 'pan', ...p, baseX: offset.x, baseY: offset.y, moved: false }; event.currentTarget.setPointerCapture(event.pointerId) }} />
        <g transform={`scale(${zoom}) translate(${offset.x} ${offset.y})`}>
          {circuit.nets.flatMap((net, lane) => net.terminals.slice(1).map(terminal => {
            const a = terminalPositions[net.terminals[0]], b = terminalPositions[terminal]
            if (!a || !b) return null
            return <path key={net.id + terminal} d={wirePath(a, b, lane)} fill="none" className={`net-path ${roles[net.id]}${selectedNet?.id === net.id ? ' selected' : ''}`} onClick={() => select(terminal)}><title>{net.terminals.map(t => terminalName(t, labels)).join(' ↔ ')}</title></path>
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
            return <g key={part.id} data-part={part.id} className={`circuit-part${selectedPart === part.id ? ' selected' : ''}`} tabIndex={0} role="button" aria-pressed={selectedPart === part.id} aria-label={`${part.label} ${shown}.${doing ? ` ${doing}.` : ''} Enter opens its settings, arrow keys move it, Delete removes it`} onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setDrawer({ kind: 'part', id: part.id }); return }
              if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
              event.preventDefault()
              onChange({ ...circuit, parts: circuit.parts.map(p => p.id === part.id ? { ...p, x: Math.max(0, Math.min(3800, p.x + (event.key === 'ArrowRight' ? 10 : event.key === 'ArrowLeft' ? -10 : 0))), y: Math.max(0, Math.min(3800, p.y + (event.key === 'ArrowDown' ? 10 : event.key === 'ArrowUp' ? -10 : 0))) } : p) })
            }} onPointerDown={event => { if ((event.target as Element).closest('[data-terminal]')) return; const p = point(event); drag.current = { id: part.id, ...p, baseX: part.x, baseY: part.y, moved: false }; setDragging(true); event.currentTarget.setPointerCapture(event.pointerId) }}>
              <rect x={part.x} y={part.y} width="100" height="64" rx="10" className="part-body" />
              {screens[part.id] ? <><text x={part.x + 50} y={part.y + 13} textAnchor="middle" className="part-label">{part.label}</text><DisplayScreen x={part.x + 6} y={part.y + (part.kind === 'lcd' ? 24 : 18)} kind={screens[part.id].kind} height={screens[part.id].height} state={displays[part.id]} /></>
                : <><PartGlyph kind={part.kind} x={part.x + 43} y={part.y + 8} /><text x={part.x + 50} y={part.y + 36} textAnchor="middle" className="part-label">{part.label}</text>{' '}<text x={part.x + 50} y={part.y + 51} textAnchor="middle" className="part-value">{shown}</text></>}
              {part.kind === 'servo' && <ServoBadge x={part.x + 100} y={part.y} angle={status[part.id]?.angle} />}
              {part.kind === 'buzzer' && <BuzzerBadge x={part.x + 100} y={part.y} active={status[part.id]?.frequency != null} />}
              {part.kind === 'led' && <g aria-hidden="true"><circle cx={part.x + 86} cy={part.y + 14} r="7" className="led-lens" />{(glow(part.id) ?? 0) > 0 && <circle cx={part.x + 86} cy={part.y + 14} r="7" className="led-glow" opacity={0.25 + 0.75 * glow(part.id)!} filter="url(#led-bloom)" />}</g>}
            </g>
          })}
          {wire && <line x1={terminalPositions[wire.from].x} y1={terminalPositions[wire.from].y} x2={wire.target ? terminalPositions[wire.target].x : wire.at.x} y2={wire.target ? terminalPositions[wire.target].y : wire.at.y} className={`wire-ghost${wire.target ? ' snapped' : ''}`} />}
          {terminals.map(terminal => { const p = terminalPositions[terminal], label = terminal.split(':')[1], isBoard = terminal.startsWith('board:'), isRight = p.x === BOARD_RIGHT, lit = connected.has(terminal); return <g key={terminal} role="button" tabIndex={0} data-terminal={terminal} aria-label={`Pin ${terminalName(terminal, labels)}. Drag to another pin to connect, or press Enter for its settings`} className={`terminal${wire && terminal !== wire.from ? ' target' : ''}${wire?.target === terminal ? ' snap' : ''}`} onPointerDown={event => { event.stopPropagation(); setWire({ from: terminal, at: p, target: null, moved: false }); setDragging(true); svg.current?.setPointerCapture(event.pointerId) }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(terminal) } }}>
            <circle cx={p.x} cy={p.y} r={12} className="terminal-hit" />
            <circle cx={p.x} cy={p.y} r={lit || wire?.target === terminal ? 5 : 4} className={lit || wire?.from === terminal ? 'terminal-dot selected' : 'terminal-dot'} />
            <text x={p.x + (isBoard ? isRight ? -10 : 10 : 0)} y={p.y + (isBoard ? 4 : -7)} textAnchor={isBoard ? isRight ? 'end' : 'start' : 'middle'} className={isBoard ? 'board-pin-label' : 'port-label'}>{label}</text>
          </g> })}
        </g>
      </svg>

      <div className="canvas-dock">
        <button type="button" className={`dock-add${tray ? ' open' : ''}`} aria-expanded={tray} disabled={full && !tray} title={full ? 'A circuit holds up to 50 parts' : undefined} onClick={() => { setTray(open => !open); setDrawer(null) }}><Plus size={15} />Add a Part</button>
        {!tray && circuit.nets.length < 2 && <span className="canvas-hint"><Cable size={14} aria-hidden="true" />Drag from one pin to another to connect them</span>}
        {tray && <PartTray full={full} onAdd={kind => addPart(kind)} onClose={() => setTray(false)} />}
      </div>

      {shownDrawer && <CircuitDrawer view={shownDrawer} circuit={circuit} board={board} terminals={terminals} problems={Object.fromEntries(Object.entries(screens).map(([id, wiring]) => [id, wiring.problem]))} onChange={onChange} onView={next => { setDrawer(next); if (next) setTray(false) }} onAnnounce={announce} />}

      <div className="canvas-toolbar" role="toolbar" aria-label="Canvas">
        <button type="button" className="icon-button" title="Zoom Out" aria-label="Zoom Out" onClick={() => zoomTo(zoom - .15)}><Minus size={15} /></button>
        <span className="zoom-level" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" className="icon-button" title="Zoom In" aria-label="Zoom In" onClick={() => zoomTo(zoom + .15)}><Plus size={15} /></button>
        <button type="button" title="Reset Zoom and Position" onClick={() => { setZoom(1); setOffset({ x: 0, y: 0 }); setFitted({ key: viewKey, view: fitView(pinNames.length, circuit) }) }}><Scan size={15} />Fit to View</button>
        <span className="toolbar-divider" aria-hidden="true" />
        <button type="button" aria-pressed={shownDrawer?.kind === 'wires'} onClick={() => setDrawer(d => d?.kind === 'wires' ? null : { kind: 'wires' })}><Cable size={15} />Wires<span className="count">{circuit.nets.length}</span></button>
        <button type="button" className="icon-button" aria-pressed={shownDrawer?.kind === 'info'} title="How Parts Are Simulated" aria-label="How Parts Are Simulated" onClick={() => setDrawer(d => d?.kind === 'info' ? null : { kind: 'info' })}><Info size={15} /></button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    </div>

    {circuit.parts.some(part => CONTROLLED.includes(part.kind)) && <div className="part-controls" role="group" aria-label="Part Controls">
      {circuit.parts.filter(part => CONTROLLED.includes(part.kind)).map(part => <div className="part-actions" key={part.id}><span>{part.label}</span>{part.kind === 'potentiometer' && <label className="pot-slider"><span className="sr-only">{part.label} wiper position</span><input type="range" min="0" max="100" step="1" value={Math.round((controls[part.id] ?? 0.5) * 100)} onChange={e => onControl(part.id, Number(e.target.value) / 100)} aria-valuetext={`${Math.round((controls[part.id] ?? 0.5) * 100)} percent toward terminal 2`} /><output>{Math.round((controls[part.id] ?? 0.5) * 100)} %</output></label>}{part.kind === 'joystick' && (() => { const stick = stickOf(part, controls); return <><AxisSlider label="Horizontal" part={part} share={stick.horizontal} low="Left" high="Right" onChange={value => onControl(part.id, value)} /><AxisSlider label="Vertical" part={part} share={stick.vertical} low="Down" high="Up" onChange={value => onControl(verticalKey(part.id), value)} /><HoldButton label="Press Stick" running={running} onHold={down => onButton(part.id, down)} /></> })()}{part.kind === 'encoder' && (() => { const steps = encoderSteps(part, controls); return <><button type="button" onClick={() => onControl(part.id, steps - 1)}><RotateCcw size={13} />Turn Left</button><button type="button" onClick={() => onControl(part.id, steps + 1)}><RotateCw size={13} />Turn Right</button><HoldButton label="Press Knob" running={running} onHold={down => onButton(part.id, down)} /></> })()}{(part.kind === 'light' || part.kind === 'temperature' || part.kind === 'distance' || isClimate(part.kind) || isModule(part.kind)) && <SensorSlider part={part} kind={part.kind} reading={sensorReading(part, controls)} onChange={value => onControl(part.id, value)} />}{isClimate(part.kind) && <HumiditySlider part={part} kind={part.kind} percent={humidityReading(part, controls)} onChange={value => onControl(humidityKey(part.id), value)} />}{isBusSensor(part.kind) && (() => { const readings = busReadings(part, controls); return BUS_SENSORS[part.kind].quantities.map((q, i) => <BusSlider key={q.label} part={part} quantity={q} reading={readings[i]} onChange={value => onControl(quantityKey(part.id, q), value)} />) })()}{part.kind === 'motion' && (() => { const seen = motionSeen(sensorReading(part, controls)); return <button type="button" aria-pressed={seen} onClick={() => onControl(part.id, seen ? 0 : 1)}>Motion {seen ? 'On' : 'Off'}</button> })()}{part.kind === 'button' && <HoldButton label="Hold Button" running={running} onHold={down => onButton(part.id, down)} />}{part.kind === 'buzzer' && <button type="button" aria-pressed={sound} onClick={() => setSound(on => !on)}>{sound ? <Volume2 size={13} /> : <VolumeX size={13} />}Sound {sound ? 'On' : 'Off'}</button>}</div>)}
    </div>}
  </div>
}

/** Sets a sensor's reading while the sketch runs: light on a log scale from 0.1 to 100,000 lux, temperature from −24 to 80 °C, distance from 2 to 400 cm. */
const SLIDER_NAMES: Record<SliderSensor, string> = { light: 'light level', temperature: 'temperature', distance: 'distance to the object', dht11: 'temperature', dht22: 'temperature', ...Object.fromEntries(Object.entries(MODULES).map(([kind, { senses }]) => [kind, senses])) as Record<ModuleKind, string> }
function SensorSlider({ part, kind, reading, onChange }: { part: Part; kind: SliderSensor; reading: number; onChange: (value: number) => void }) {
  const text = SENSORS[kind].describe(reading)
  return <label className="pot-slider sensor-slider"><span className="sr-only">{part.label} {SLIDER_NAMES[kind]}</span><input type="range" min="0" max="1000" step="1" value={sliderOf(kind, reading)} onChange={e => onChange(readingOf(kind, Number(e.target.value)))} aria-valuetext={text} /><output>{text}</output></label>
}

/** Holds a part's push switch down while pressed with the pointer or Space. It works only while the sketch runs. */
function HoldButton({ label, running, onHold }: { label: string; running: boolean; onHold: (down: boolean) => void }) {
  return <button type="button" disabled={!running} title={running ? undefined : `Press Run to use ${label}`} onPointerDown={() => onHold(true)} onPointerUp={() => onHold(false)} onPointerLeave={() => onHold(false)} onKeyDown={e => { if (e.code === 'Space') { e.preventDefault(); onHold(true) } }} onKeyUp={e => { if (e.code === 'Space') onHold(false) }} onBlur={() => onHold(false)}>{label}</button>
}

/** One joystick axis, 0 to 100 %, with 50 % at rest. */
function AxisSlider({ label, part, share, low, high, onChange }: { label: string; part: Part; share: number; low: string; high: string; onChange: (value: number) => void }) {
  const text = share === 50 ? 'Centred' : share < 50 ? `${low} ${(50 - share) * 2} %` : `${high} ${(share - 50) * 2} %`
  return <label className="pot-slider sensor-slider"><span className="sr-only">{part.label} {label.toLowerCase()} position</span><input type="range" min="0" max="100" step="1" value={share} onChange={e => onChange(Number(e.target.value))} onDoubleClick={() => onChange(50)} aria-valuetext={`${label} ${text}`} /><output>{text}</output></label>
}

/** Sets one quantity an I2C sensor measures, such as a BME280's pressure or an MPU-6050's roll. */
function BusSlider({ part, quantity, reading, onChange }: { part: Part; quantity: Quantity; reading: number; onChange: (value: number) => void }) {
  const text = quantity.describe(reading)
  return <label className="pot-slider sensor-slider"><span className="sr-only">{part.label} {quantity.label.toLowerCase()}</span><input type="range" min="0" max="1000" step="1" value={busSlider(quantity, reading)} onChange={e => onChange(busReadingOf(quantity, Number(e.target.value)))} aria-valuetext={`${quantity.label} ${text}`} /><output>{text}</output></label>
}

/** Sets a DHT sensor's relative humidity: 20 to 90 % for a DHT11, 0 to 100 % for a DHT22. */
function HumiditySlider({ part, kind, percent, onChange }: { part: Part; kind: ClimateKind; percent: number; onChange: (value: number) => void }) {
  const text = describeHumidity(percent)
  return <label className="pot-slider sensor-slider"><span className="sr-only">{part.label} relative humidity</span><input type="range" min="0" max="1000" step="1" value={humiditySlider(kind, percent)} onChange={e => onChange(humidityOf(kind, Number(e.target.value)))} aria-valuetext={`${text} relative humidity`} /><output>{text}</output></label>
}

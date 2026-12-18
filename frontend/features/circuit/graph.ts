import type { Circuit, Net } from '../project/types'
import { humidityReading, isClimate, isModule, isSensor, lightDark, lightVolts, moduleHigh, moduleVolts, motionSeen, sensorReading, temperatureVolts, type ClimateKind, type SensorKind } from './sensors'
import { encoderSteps, stickOf, stickVolts } from './controls'
import { busAddress, busReadings, isBusSensor, type BusSensorKind } from './bus-sensors'
export const partPorts = { led: ['A', 'K'], resistor: ['1', '2'], button: ['1', '2'], potentiometer: ['1', 'W', '2'], servo: ['SIG', 'VCC', 'GND'], buzzer: ['+', '-'], lcd: ['GND', 'VCC', 'SDA', 'SCL'], oled: ['GND', 'VCC', 'SCL', 'SDA'], light: ['VCC', 'GND', 'DO', 'AO'], temperature: ['VCC', 'OUT', 'GND'], motion: ['VCC', 'OUT', 'GND'], distance: ['VCC', 'TRIG', 'ECHO', 'GND'], dht11: ['VCC', 'SDA', 'NC', 'GND'], dht22: ['VCC', 'SDA', 'NC', 'GND'], bme280: ['VCC', 'GND', 'SCL', 'SDA'], mpu6050: ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'], relay: ['VCC', 'GND', 'IN'], joystick: ['VCC', 'VERT', 'HORZ', 'SEL', 'GND'], encoder: ['CLK', 'DT', 'SW', 'VCC', 'GND'], gas: ['VCC', 'GND', 'DO', 'AO'], flame: ['VCC', 'GND', 'DO', 'AO'], sound: ['VCC', 'GND', 'DO', 'AO'], soil: ['VCC', 'GND', 'DO', 'AO'], rain: ['VCC', 'GND', 'DO', 'AO'] }

/** Parts with a push switch: pressing it joins the first port to the second. A push button's pins both read as released. */
const SWITCHES: Partial<Record<Circuit['parts'][number]['kind'], [string, string]>> = { button: ['1', '2'], joystick: ['SEL', 'GND'], encoder: ['SW', 'GND'] }

/** Merge nets on connection; a terminal always belongs to a single net. */
export function connect(circuit: Circuit, from: string, to: string): Circuit {
  if (from === to) return circuit
  const connected = circuit.nets.filter(net => net.terminals.includes(from) || net.terminals.includes(to))
  const rest = circuit.nets.filter(net => !connected.includes(net))
  const net: Net = { id: connected[0]?.id || `net_${Date.now().toString(36)}`, label: connected[0]?.label || 'Connection', terminals: [...new Set([from, to, ...connected.flatMap(n => n.terminals)])] }
  return { ...circuit, nets: [...rest, net] }
}

/** Pin number of a digital board terminal: D13 on Arduino boards, GPIO17 (BCM) on a Raspberry Pi. */
const digitalPin = (terminal: string): number | null => { const m = /^board:(?:D|GPIO)(\d+)$/.exec(terminal); return m ? Number(m[1]) : null }

/** Push-switch model: closing a switch joins its two terminals, so a pin it reaches reads low when that reaches GND. */
export function buttonInputs(circuit: Circuit, pressed: Set<string>): Record<number, boolean> {
  const links = new Map<string, Set<string>>()
  const join = (a: string, b: string) => { if (!links.has(a)) links.set(a, new Set()); links.get(a)!.add(b); if (!links.has(b)) links.set(b, new Set()); links.get(b)!.add(a) }
  for (const net of circuit.nets) for (const terminal of net.terminals) join(net.terminals[0], terminal)
  const inputs: Record<number, boolean> = {}
  for (const part of circuit.parts) {
    const ports = SWITCHES[part.kind]
    if (!ports) continue
    const watched = part.kind === 'button' ? ports : [ports[0]]
    for (const net of circuit.nets.filter(n => watched.some(port => n.terminals.includes(`${part.id}:${port}`)))) {
      for (const t of net.terminals) { const n = digitalPin(t); if (n !== null) inputs[n] = true }
    }
    if (pressed.has(part.id)) join(`${part.id}:${ports[0]}`, `${part.id}:${ports[1]}`)
  }
  const seen = new Set<string>(), queue = ['board:GND']
  while (queue.length) { const t = queue.pop()!; if (seen.has(t)) continue; seen.add(t); queue.push(...(links.get(t) || [])) }
  for (const pin of Object.keys(inputs)) if ([...seen].some(t => digitalPin(t) === Number(pin))) inputs[Number(pin)] = false
  return inputs
}

const RAILS: Record<string, number> = { 'board:5V': 5, 'board:3V3': 3.3, 'board:GND': 0 }

/**
 * Voltages (0–5 V) the circuit applies to analog inputs, keyed by channel (A0 = 0).
 * Resolved purely from connectivity: an analog pin tied to a power rail takes that voltage, and a
 * potentiometer whose two ends are both tied to rails drives its wiper between them (position 0 =
 * terminal 1, 1 = terminal 2). A powered light or temperature sensor drives its AO or OUT pin from its reading.
 * Series resistors, loads and other sources are not modelled. `positions` holds each part's live control:
 * a potentiometer's position from 0 to 1, a sensor's reading.
 */
export function analogInputs(circuit: Circuit, positions: Record<string, number> = {}): Record<number, number> {
  const netOf = new Map<string, Net>()
  for (const net of circuit.nets) for (const terminal of net.terminals) netOf.set(terminal, net)
  const rail = (terminal: string): number | null => {
    const levels = new Set((netOf.get(terminal)?.terminals || []).flatMap(t => t in RAILS ? [RAILS[t]] : []))
    return levels.size === 1 ? [...levels][0] : null
  }
  const channelOf = (terminal: string) => /^board:A[0-5]$/.test(terminal) ? Number(terminal.slice(7)) : null
  const volts: Record<number, number> = {}
  for (const net of circuit.nets) for (const terminal of net.terminals) {
    const channel = channelOf(terminal), level = channel === null ? null : rail(terminal)
    if (channel !== null && level !== null) volts[channel] = level
  }
  for (const part of circuit.parts.filter(p => p.kind === 'potentiometer')) {
    const wiper = netOf.get(`${part.id}:W`), low = rail(`${part.id}:1`), high = rail(`${part.id}:2`)
    if (!wiper || low === null || high === null) continue
    const position = Math.min(1, Math.max(0, positions[part.id] ?? 0.5))
    for (const terminal of wiper.terminals) {
      const channel = channelOf(terminal)
      if (channel !== null) volts[channel] = Math.round((low + (high - low) * position) * 1000) / 1000
    }
  }
  for (const [id, { supply, reading, kind }] of Object.entries(sensorSupplies(circuit, positions))) {
    if (kind === 'distance' || isClimate(kind)) continue // Timed pulses, made by the engine (see rangers() and climates()).
    // A motion sensor's OUT is digital, but an analog pin still reads it: the full supply while it sees motion.
    const port = kind === 'light' || isModule(kind) ? 'AO' : 'OUT', level = kind === 'light' ? lightVolts(reading, supply) : isModule(kind) ? moduleVolts(kind, reading, supply) : kind === 'temperature' ? temperatureVolts(reading, supply) : motionSeen(reading) ? supply : 0
    for (const terminal of netOf.get(`${id}:${port}`)?.terminals || []) {
      const channel = channelOf(terminal)
      if (channel !== null) volts[channel] = Math.round(level * 1000) / 1000
    }
  }
  const { railOn } = connectivity(circuit)
  for (const part of circuit.parts.filter(p => p.kind === 'joystick')) {
    const vcc = railOn(`${part.id}:VCC`, ['board:5V', 'board:3V3']), ground = railOn(`${part.id}:GND`, ['board:GND'])
    if (!vcc || vcc.resistor || !ground || ground.resistor) continue
    for (const [port, level] of Object.entries(stickVolts(stickOf(part, positions), RAILS[vcc.terminal]))) {
      for (const terminal of netOf.get(`${part.id}:${port}`)?.terminals || []) {
        const channel = channelOf(terminal)
        if (channel !== null) volts[channel] = Math.round(level * 1000) / 1000
      }
    }
  }
  return volts
}

export interface SensorSupply { kind: SensorKind; supply: number; reading: number }

/**
 * Sensors that can give a reading: VCC wired straight to 5V or 3V3 and GND straight to GND. Their outputs
 * scale with that supply. `controls` holds live readings by part id (lux, °C, motion 1 or 0); otherwise the part's value is used.
 */
export function sensorSupplies(circuit: Circuit, controls: Record<string, number> = {}): Record<string, SensorSupply> {
  const { railOn } = connectivity(circuit)
  const supplies: Record<string, SensorSupply> = {}
  for (const part of circuit.parts) {
    if (!isSensor(part.kind)) continue
    const vcc = railOn(`${part.id}:VCC`, ['board:5V', 'board:3V3']), ground = railOn(`${part.id}:GND`, ['board:GND'])
    if (vcc && !vcc.resistor && ground && !ground.resistor) supplies[part.id] = { kind: part.kind, supply: RAILS[vcc.terminal], reading: sensorReading(part, controls) }
  }
  return supplies
}

/** Digital levels from sensors: the light module's DO is high while it is dark, a motion sensor's OUT while it sees motion, and each other module's DO as its kind says. */
export function sensorInputs(circuit: Circuit, controls: Record<string, number> = {}): Record<number, boolean> {
  const netOf = new Map<string, Net>()
  for (const net of circuit.nets) for (const terminal of net.terminals) netOf.set(terminal, net)
  const inputs: Record<number, boolean> = {}
  for (const [id, { kind, supply, reading }] of Object.entries(sensorSupplies(circuit, controls))) {
    if (kind === 'temperature' || kind === 'distance' || isClimate(kind)) continue
    const [port, high] = kind === 'light' ? ['DO', lightDark(reading, supply)] : isModule(kind) ? ['DO', moduleHigh(reading)] : ['OUT', motionSeen(reading)]
    for (const terminal of netOf.get(`${id}:${port}`)?.terminals || []) { const n = digitalPin(terminal); if (n !== null) inputs[n] = high }
  }
  return inputs
}

/** A powered ultrasonic distance sensor with TRIG and ECHO on digital pins, and how far away its object is. */
export interface Ranger { trig: number; echo: number; cm: number }
export function rangers(circuit: Circuit, controls: Record<string, number> = {}): Ranger[] {
  const netOf = new Map<string, Net>()
  for (const net of circuit.nets) for (const terminal of net.terminals) netOf.set(terminal, net)
  const pinOf = (terminal: string) => (netOf.get(terminal)?.terminals || []).map(digitalPin).find(n => n !== null) ?? null
  const found: Ranger[] = []
  for (const [id, { kind, reading }] of Object.entries(sensorSupplies(circuit, controls))) {
    const trig = pinOf(`${id}:TRIG`), echo = pinOf(`${id}:ECHO`)
    if (kind === 'distance' && trig !== null && echo !== null && trig !== echo) found.push({ trig, echo, cm: reading })
  }
  return found
}

/** A powered DHT11 or DHT22 with its data pin (SDA) on a digital pin, and the temperature and humidity it reports. */
export interface Climate { pin: number; kind: ClimateKind; celsius: number; humidity: number }
export function climates(circuit: Circuit, controls: Record<string, number> = {}): Climate[] {
  const netOf = new Map<string, Net>()
  for (const net of circuit.nets) for (const terminal of net.terminals) netOf.set(terminal, net)
  const parts = new Map(circuit.parts.map(part => [part.id, part]))
  const found: Climate[] = []
  for (const [id, { kind, reading }] of Object.entries(sensorSupplies(circuit, controls))) {
    if (!isClimate(kind)) continue
    const pin = (netOf.get(`${id}:SDA`)?.terminals || []).map(digitalPin).find(n => n !== null) ?? null
    if (pin !== null && !found.some(c => c.pin === pin)) found.push({ pin, kind, celsius: reading, humidity: humidityReading(parts.get(id)!, controls) })
  }
  return found
}

/**
 * A rotary encoder with CLK and DT on two digital pins, and how many clicks it has turned. Its own pull-ups hold both
 * high, as on Wokwi's KY-040, so it works with VCC left open; the engine plays out each click (see CLICK_LEVELS).
 */
export interface Encoder { clk: number; dt: number; steps: number }
export function encoders(circuit: Circuit, controls: Record<string, number> = {}): Encoder[] {
  const netOf = new Map<string, Net>()
  for (const net of circuit.nets) for (const terminal of net.terminals) netOf.set(terminal, net)
  const pinOf = (terminal: string) => (netOf.get(terminal)?.terminals || []).map(digitalPin).find(n => n !== null) ?? null
  const found: Encoder[] = []
  for (const part of circuit.parts.filter(p => p.kind === 'encoder')) {
    const clk = pinOf(`${part.id}:CLK`), dt = pinOf(`${part.id}:DT`)
    if (clk !== null && dt !== null && clk !== dt && !found.some(e => [e.clk, e.dt].includes(clk) || [e.clk, e.dt].includes(dt))) found.push({ clk, dt, steps: encoderSteps(part, controls) })
  }
  return found
}

/** Pins a sensor output drives (high or low), as opposed to a button that only pulls low or lets go. */
export const drivenPins = (circuit: Circuit, controls: Record<string, number> = {}): number[] =>
  [...Object.keys(sensorInputs(circuit, controls)).map(Number), ...rangers(circuit, controls).map(r => r.echo), ...climates(circuit, controls).map(c => c.pin), ...encoders(circuit, controls).flatMap(e => [e.clk, e.dt])]

/** Every digital input the circuit drives: push buttons, then sensor outputs. */
export function digitalInputs(circuit: Circuit, pressed: Set<string>, controls: Record<string, number> = {}): Record<number, boolean> {
  return { ...buttonInputs(circuit, pressed), ...sensorInputs(circuit, controls) }
}

export interface LedDrive { pin: string; activeLow: boolean; resistor: boolean }

/** Connectivity lookups shared by the part models. */
function connectivity(circuit: Circuit) {
  const netOf = new Map<string, Net>()
  for (const net of circuit.nets) for (const terminal of net.terminals) netOf.set(terminal, net)
  const resistors = new Set(circuit.parts.filter(p => p.kind === 'resistor').map(p => p.id))
  /** Terminals reachable from one terminal: its net, plus the far side of at most one resistor. */
  const reach = (terminal: string): { terminal: string; resistor: boolean }[] => {
    const near = (netOf.get(terminal)?.terminals || [terminal]).map(t => ({ terminal: t, resistor: false }))
    const far = near.flatMap(({ terminal: t }) => {
      const [id, port] = t.split(':')
      if (!resistors.has(id)) return []
      const other = `${id}:${port === '1' ? '2' : '1'}`
      return (netOf.get(other)?.terminals || []).map(x => ({ terminal: x, resistor: true }))
    })
    return [...near, ...far]
  }
  return {
    reach,
    pinOn: (terminal: string) => reach(terminal).find(r => digitalPin(r.terminal) !== null),
    railOn: (terminal: string, rails: string[]) => reach(terminal).find(r => rails.includes(r.terminal)),
  }
}

/**
 * Which board pin switches each LED, from connectivity alone. An LED is driven when one leg reaches a
 * digital pin (directly or through one resistor) and the other leg reaches the matching rail: GND on the
 * cathode for an active-high pin, or 5V/3V3 on the anode for an active-low pin. LEDs without a
 * complete path are left out. Nothing here models current or forward voltage.
 */
export function ledDrives(circuit: Circuit): Record<string, LedDrive> {
  const { pinOn, railOn } = connectivity(circuit)
  const drives: Record<string, LedDrive> = {}
  for (const led of circuit.parts.filter(p => p.kind === 'led')) {
    const anodePin = pinOn(`${led.id}:A`), cathodeGround = railOn(`${led.id}:K`, ['board:GND'])
    if (anodePin && cathodeGround) { drives[led.id] = { pin: anodePin.terminal.slice(6), activeLow: false, resistor: anodePin.resistor || cathodeGround.resistor }; continue }
    const cathodePin = pinOn(`${led.id}:K`), anodeSupply = railOn(`${led.id}:A`, ['board:5V', 'board:3V3'])
    if (cathodePin && anodeSupply) drives[led.id] = { pin: cathodePin.terminal.slice(6), activeLow: true, resistor: cathodePin.resistor || anodeSupply.resistor }
  }
  return drives
}

export interface SignalDrive { pin: string; powered: boolean }

/** A relay module whose Value says Active Low switches on while IN is low, like most real modules with an optocoupler; any other Value is active high, as in Wokwi. */
export const relayActiveLow = (value: string) => /\blow\b/i.test(value)

/**
 * The pin that drives each servo, relay module or passive buzzer. A relay module needs VCC and GND too. A servo also needs 5 V on VCC and GND on GND before it
 * can move; a buzzer needs its other leg on GND. Parts without a driving pin are left out.
 */
export function signalDrives(circuit: Circuit): Record<string, SignalDrive> {
  const { pinOn, railOn } = connectivity(circuit)
  const drives: Record<string, SignalDrive> = {}
  for (const part of circuit.parts) {
    if (part.kind === 'servo') {
      const signal = pinOn(`${part.id}:SIG`)
      if (!signal) continue
      /** Power must be wired directly, not through a resistor. */
      const direct = (port: string, rail: string) => railOn(`${part.id}:${port}`, [rail])?.resistor === false
      const powered = direct('VCC', 'board:5V') && direct('GND', 'board:GND')
      drives[part.id] = { pin: signal.terminal.slice(6), powered }
    } else if (part.kind === 'relay') {
      // A relay module's coil needs its own supply; IN only switches the transistor that drives it.
      const signal = pinOn(`${part.id}:IN`)
      if (!signal) continue
      const vcc = railOn(`${part.id}:VCC`, ['board:5V', 'board:3V3']), ground = railOn(`${part.id}:GND`, ['board:GND'])
      drives[part.id] = { pin: signal.terminal.slice(6), powered: vcc?.resistor === false && ground?.resistor === false }
    } else if (part.kind === 'buzzer') {
      for (const [live, other] of [['+', '-'], ['-', '+']]) {
        const signal = pinOn(`${part.id}:${live}`)
        if (signal && railOn(`${part.id}:${other}`, ['board:GND'])) { drives[part.id] = { pin: signal.terminal.slice(6), powered: true }; break }
      }
    }
  }
  return drives
}

export interface DisplayWiring {
  kind: 'lcd' | 'oled'
  /** 7-bit I2C address from the part's value ("0x27"), or the module's usual default. */
  address: number
  /** OLED panel height: 32 when the value says 128x32, otherwise 64. */
  height: 64 | 32
  /** Why the display cannot work, or null when it is on the bus and powered. */
  problem: string | null
}

/** I2C data and clock pins of each board that has a hardware I2C bus. */
export const I2C_PINS: Record<string, { sda: string; scl: string }> = { uno: { sda: 'A4', scl: 'A5' }, nano: { sda: 'A4', scl: 'A5' }, mega: { sda: 'D20', scl: 'D21' }, pi4: { sda: 'GPIO2', scl: 'GPIO3' } }
const DEFAULT_ADDRESS = { lcd: 0x27, oled: 0x3c }

/** "0x3F", "0x3f (A0 bridged)" → 63; anything else gives the default for that kind of display. */
export function displayAddress(kind: 'lcd' | 'oled', value: string): number {
  const match = /0x([0-9a-f]{1,2})\b/i.exec(value)
  const address = match ? parseInt(match[1], 16) : NaN
  return address >= 0x08 && address <= 0x77 ? address : DEFAULT_ADDRESS[kind]
}

type I2CKind = 'lcd' | 'oled' | BusSensorKind
interface I2CWiring { kind: I2CKind; address: number; problem: string | null }

/**
 * Each I2C display and sensor in the circuit and whether it can work: SDA and SCL wired straight to the board's I2C
 * pins, VCC to 5V or 3V3, GND to GND, and an address no other part on the bus answers. Only the Uno simulation
 * emulates the I2C bus, so other boards say so. An MPU-6050 answers at 0x69 when its AD0 pin is wired to the supply.
 */
function i2cWiring(circuit: Circuit, boardId: string): Record<string, I2CWiring> {
  const { reach } = connectivity(circuit)
  const direct = (terminal: string, targets: string[]) => reach(terminal).some(r => !r.resistor && targets.includes(r.terminal))
  const pins = I2C_PINS[boardId]
  const result: Record<string, I2CWiring> = {}
  for (const part of circuit.parts) {
    const kind = part.kind
    if (kind !== 'lcd' && kind !== 'oled' && !isBusSensor(kind)) continue
    const missing: string[] = []
    if (pins && !direct(`${part.id}:SDA`, [`board:${pins.sda}`])) missing.push(`SDA to ${pins.sda}`)
    if (pins && !direct(`${part.id}:SCL`, [`board:${pins.scl}`])) missing.push(`SCL to ${pins.scl}`)
    if (!direct(`${part.id}:VCC`, ['board:5V', 'board:3V3'])) missing.push('VCC to 5V')
    if (!direct(`${part.id}:GND`, ['board:GND'])) missing.push('GND to GND')
    const address = kind === 'mpu6050' ? (direct(`${part.id}:AD0`, ['board:5V', 'board:3V3']) ? 0x69 : 0x68)
      : isBusSensor(kind) ? busAddress(kind, part.value) : displayAddress(kind, part.value)
    const clash = Object.entries(result).find(([, other]) => other.address === address && !other.problem)
    const problem = boardId !== 'uno' ? `I2C ${isBusSensor(kind) ? 'sensors' : 'displays'} run in the Uno simulation only`
      : missing.length ? `Connect ${missing.join(', ')}`
        : clash ? `${clash[0]} already uses address 0x${address.toString(16)}` : null
    result[part.id] = { kind, address, problem }
  }
  return result
}

/** Each I2C display in the circuit and whether it can work, as i2cWiring decides. */
export function displayWiring(circuit: Circuit, boardId: string): Record<string, DisplayWiring> {
  const heights = new Map(circuit.parts.map(part => [part.id, part.kind === 'oled' && /128\s*[x×]\s*32/i.test(part.value) ? 32 as const : 64 as const]))
  const result: Record<string, DisplayWiring> = {}
  for (const [id, { kind, address, problem }] of Object.entries(i2cWiring(circuit, boardId))) {
    if (kind === 'lcd' || kind === 'oled') result[id] = { kind, address, height: heights.get(id)!, problem }
  }
  return result
}

export interface BusSensorWiring { kind: BusSensorKind; address: number; problem: string | null }
/** Each I2C sensor in the circuit and whether it can work, as i2cWiring decides. */
export function busSensorWiring(circuit: Circuit, boardId: string): Record<string, BusSensorWiring> {
  const result: Record<string, BusSensorWiring> = {}
  for (const [id, { kind, address, problem }] of Object.entries(i2cWiring(circuit, boardId))) {
    if (isBusSensor(kind)) result[id] = { kind, address, problem }
  }
  return result
}

export interface BusSensorSpec { id: string; kind: BusSensorKind; address: number; readings: number[] }
/** The sensors the simulator should put on the I2C bus, the ones with no wiring problem, with their readings. */
export function busSensorSpecs(circuit: Circuit, boardId: string, controls: Record<string, number> = {}): BusSensorSpec[] {
  const parts = new Map(circuit.parts.map(part => [part.id, part]))
  return Object.entries(busSensorWiring(circuit, boardId)).filter(([, w]) => !w.problem).map(([id, w]) => ({ id, kind: w.kind, address: w.address, readings: busReadings(parts.get(id)!, controls) }))
}

export interface DisplaySpec { id: string; kind: 'lcd' | 'oled'; address: number; height: 64 | 32 }

/** The displays the simulator should put on the I2C bus: the ones with no wiring problem. */
export function displaySpecs(circuit: Circuit, boardId: string): DisplaySpec[] {
  return Object.entries(displayWiring(circuit, boardId)).filter(([, d]) => !d.problem).map(([id, d]) => ({ id, kind: d.kind, address: d.address, height: d.height }))
}

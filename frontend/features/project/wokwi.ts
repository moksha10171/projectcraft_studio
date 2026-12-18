/**
 * Conversion between a ProjectCraft circuit and Wokwi's diagram.json (https://docs.wokwi.com/diagram-format),
 * the open format also read by the Wokwi VS Code extension and wokwi-cli. It lets a learner move a circuit
 * between ProjectCraft and Wokwi in either direction. Only parts both tools model are converted; anything else
 * is reported, never silently dropped.
 */
import { connect, displayAddress, partPorts, relayActiveLow } from '../circuit/graph'
import { BUS_SENSORS, busAddress, busReadings, describeBus, tiltAcceleration, tiltOf } from '../circuit/bus-sensors'
import { describeHumidity, humidityReading, sensorReading, SENSORS } from '../circuit/sensors'
import type { Circuit, Part, ProjectContent } from './types'

export interface WokwiPart { type: string; id: string; top?: number; left?: number; rotate?: number; hide?: boolean; attrs?: Record<string, string> }
export type WokwiConnection = [string, string, string, string[]?]
export interface WokwiDiagram { version: 1; author: string; editor: string; parts: WokwiPart[]; connections: WokwiConnection[]; dependencies?: Record<string, string> }

type ArduinoBoard = Exclude<ProjectContent['boardId'], 'pi4'>
const BOARD_TYPES: Record<ArduinoBoard, string> = { uno: 'wokwi-arduino-uno', nano: 'wokwi-arduino-nano', mega: 'wokwi-arduino-mega' }
const PART_TYPES: Record<Part['kind'], string> = { led: 'wokwi-led', resistor: 'wokwi-resistor', button: 'wokwi-pushbutton', potentiometer: 'wokwi-potentiometer', servo: 'wokwi-servo', buzzer: 'wokwi-buzzer', lcd: 'wokwi-lcd1602', oled: 'board-ssd1306', light: 'wokwi-photoresistor-sensor', temperature: 'wokwi-ntc-temperature-sensor', motion: 'wokwi-pir-motion-sensor', distance: 'wokwi-hc-sr04', dht11: '', dht22: 'wokwi-dht22', bme280: '', mpu6050: 'wokwi-mpu6050', relay: 'wokwi-relay-module', joystick: 'wokwi-analog-joystick', encoder: 'wokwi-ky-040', gas: 'wokwi-gas-sensor', flame: '', sound: '', soil: '', rain: '' }
/** ProjectCraft port → Wokwi pin. Each push-button contact has a left and right leg; either one works. */
const PIN_OUT: Record<Part['kind'], Record<string, string>> = {
  led: { A: 'A', K: 'C' },
  resistor: { 1: '1', 2: '2' },
  button: { 1: '1.l', 2: '2.l' },
  potentiometer: { 1: 'GND', W: 'SIG', 2: 'VCC' },
  servo: { SIG: 'PWM', VCC: 'V+', GND: 'GND' },
  buzzer: { '+': '2', '-': '1' },
  lcd: { GND: 'GND', VCC: 'VCC', SDA: 'SDA', SCL: 'SCL' },
  oled: { GND: 'GND', VCC: 'VCC', SCL: 'SCL', SDA: 'SDA' },
  light: { VCC: 'VCC', GND: 'GND', DO: 'DO', AO: 'AO' },
  temperature: { VCC: 'VCC', OUT: 'OUT', GND: 'GND' },
  motion: { VCC: 'VCC', OUT: 'OUT', GND: 'GND' },
  distance: { VCC: 'VCC', TRIG: 'TRIG', ECHO: 'ECHO', GND: 'GND' },
  dht11: { VCC: 'VCC', SDA: 'SDA', NC: 'NC', GND: 'GND' },
  dht22: { VCC: 'VCC', SDA: 'SDA', NC: 'NC', GND: 'GND' },
  bme280: { VCC: 'VCC', GND: 'GND', SCL: 'SCL', SDA: 'SDA' },
  mpu6050: { VCC: 'VCC', GND: 'GND', SCL: 'SCL', SDA: 'SDA', XDA: 'XDA', XCL: 'XCL', AD0: 'AD0', INT: 'INT' },
  relay: { VCC: 'VCC', GND: 'GND', IN: 'IN' },
  joystick: { VCC: 'VCC', VERT: 'VERT', HORZ: 'HORZ', SEL: 'SEL', GND: 'GND' },
  encoder: { CLK: 'CLK', DT: 'DT', SW: 'SW', VCC: 'VCC', GND: 'GND' },
  gas: { VCC: 'VCC', GND: 'GND', DO: 'DOUT', AO: 'AOUT' },
  flame: { VCC: 'VCC', GND: 'GND', DO: 'DO', AO: 'AO' },
  sound: { VCC: 'VCC', GND: 'GND', DO: 'DO', AO: 'AO' },
  soil: { VCC: 'VCC', GND: 'GND', DO: 'DO', AO: 'AO' },
  rain: { VCC: 'VCC', GND: 'GND', DO: 'DO', AO: 'AO' },
}
const LABELS: Record<Part['kind'], string> = { led: 'LED', resistor: 'Resistor', button: 'Push Button', potentiometer: 'Potentiometer', servo: 'Servo', buzzer: 'Passive Buzzer', lcd: 'LCD 16x2', oled: 'OLED 128x64', light: 'Light Sensor', temperature: 'Temperature Sensor', motion: 'Motion Sensor', distance: 'Distance Sensor', dht11: 'DHT11 Sensor', dht22: 'DHT22 Sensor', bme280: 'BME280 Sensor', mpu6050: 'MPU-6050 Sensor', relay: 'Relay Module', joystick: 'Joystick', encoder: 'Rotary Encoder', gas: 'Gas Sensor', flame: 'Flame Sensor', sound: 'Sound Sensor', soil: 'Soil Moisture Sensor', rain: 'Rain Sensor' }

export function wokwiSupported(boardId: ProjectContent['boardId']): boardId is ArduinoBoard { return boardId in BOARD_TYPES }

/** "330 Ω", "10 kΩ", "4.7k" → "330", "10000", "4700". Null when the text is not a resistance. */
export function ohms(text: string): string | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*([kKmM]?)\s*(?:Ω|ohms?|R)?\s*$/.exec(text)
  if (!match) return null
  const scale = { '': 1, k: 1e3, K: 1e3, m: 1e6, M: 1e6 }[match[2]] ?? 1
  return String(Math.round(Number(match[1]) * scale))
}
/** "10000" → "10 kΩ", the way Studio labels resistors. */
export function ohmsLabel(value: string): string {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return '330 Ω'
  const [scaled, unit] = n >= 1e6 ? [n / 1e6, 'MΩ'] : n >= 1e3 ? [n / 1e3, 'kΩ'] : [n, 'Ω']
  return `${Number(scaled.toFixed(2))} ${unit}`
}

function boardPinOut(pin: string): string {
  if (/^D\d+$/.test(pin)) return pin.slice(1)
  if (pin === '3V3') return '3.3V'
  if (pin === 'GND') return 'GND.1'
  return pin // A0…, 5V
}

/** A Wokwi project for an Arduino circuit. Raspberry Pi 4 has no Wokwi board, so it is refused. */
export function toWokwiDiagram(content: ProjectContent): WokwiDiagram {
  if (!wokwiSupported(content.boardId)) throw new Error('Wokwi has no Raspberry Pi 4 board. Export the ProjectCraft bundle instead.')
  // Wokwi models only the DHT22. Exporting a DHT11 as one would change the readings the sketch decodes.
  if (content.circuit.parts.some(p => p.kind === 'dht11')) throw new Error('Wokwi has no DHT11. Change it to a DHT22 or export the ProjectCraft bundle instead.')
  const missing = content.circuit.parts.find(p => !PART_TYPES[p.kind])
  if (missing) throw new Error(`Wokwi has no ${missing.kind === 'bme280' ? 'BME280' : LABELS[missing.kind].toLowerCase()}. Export the ProjectCraft bundle instead.`)
  const parts: WokwiPart[] = [{ type: BOARD_TYPES[content.boardId], id: 'board', top: 0, left: 0, attrs: {} }]
  for (const part of content.circuit.parts) {
    const attrs: Record<string, string> = {}
    if (part.kind === 'resistor') attrs.value = ohms(part.value) ?? '330'
    if (part.kind === 'led') attrs.color = /^(red|green|blue|yellow|white|orange|purple)$/i.test(part.value) ? part.value.toLowerCase() : 'red'
    // Wokwi's LCD has 16 parallel pins unless it is told it sits on an I2C backpack.
    if (part.kind === 'lcd') { attrs.pins = 'i2c'; attrs.i2cAddress = `0x${displayAddress('lcd', part.value).toString(16)}` }
    if (part.kind === 'oled') attrs.i2cAddress = `0x${displayAddress('oled', part.value).toString(16)}`
    // Wokwi keeps a sensor's starting reading as text: lux="500", temperature="24".
    if (part.kind === 'light') attrs.lux = String(sensorReading(part))
    if (part.kind === 'temperature') attrs.temperature = String(sensorReading(part))
    if (part.kind === 'distance') attrs.distance = String(sensorReading(part))
    // Wokwi's gas module trips DOUT at a voltage; Studio's modules trip at half the supply.
    if (part.kind === 'gas') attrs.threshold = '2.5'
    if (part.kind === 'joystick') attrs.bounce = '0'
    if (part.kind === 'relay' && relayActiveLow(part.value)) attrs.transistor = 'pnp'
    if (part.kind === 'dht22') { attrs.temperature = String(sensorReading(part)); attrs.humidity = String(humidityReading(part)) }
    // Wokwi starts an MPU-6050 at an acceleration in g; Studio keeps its tilt.
    if (part.kind === 'mpu6050') {
      const [pitch, roll] = busReadings(part)
      const [x, y, z] = tiltAcceleration(pitch, roll).map(g => String(Number(g.toFixed(3)) || 0))
      Object.assign(attrs, { accelX: x, accelY: y, accelZ: z })
    }
    if (part.label && part.label !== LABELS[part.kind] && (part.kind === 'led' || part.kind === 'button')) attrs.label = part.label
    // Studio places parts to the right of the board; Wokwi's board graphic is about 300 px wide.
    parts.push({ type: PART_TYPES[part.kind], id: part.id, top: Math.round(part.y - 100), left: Math.round(part.x - 100), attrs })
  }
  const kinds = new Map(content.circuit.parts.map(p => [p.id, p.kind]))
  const pinName = (terminal: string) => {
    const [id, port] = terminal.split(':')
    if (id === 'board') return `board:${boardPinOut(port)}`
    const kind = kinds.get(id)
    return kind ? `${id}:${PIN_OUT[kind][port] ?? port}` : null
  }
  const color = (terminals: string[]) => terminals.includes('board:GND') ? 'black' : terminals.some(t => t === 'board:5V' || t === 'board:3V3') ? 'red' : 'green'
  const connections: WokwiConnection[] = []
  for (const net of content.circuit.nets) {
    const [first, ...rest] = net.terminals.map(pinName).filter((t): t is string => !!t)
    for (const other of rest) connections.push([first, other, color(net.terminals), []])
  }
  const dependencies = Object.fromEntries(content.dependencies.map(d => [d.name, d.version]))
  return { version: 1, author: 'ProjectCraft Studio', editor: 'wokwi', parts, connections, ...(content.dependencies.length ? { dependencies } : {}) }
}

/** "0x68, Pitch 30°, Roll -10°" from Wokwi's starting acceleration. Wokwi sets the address with AD0, as Studio does. */
function mpuValue(attrs: Record<string, string>): string {
  const g = (name: string, fallback: number) => { const n = Number.parseFloat(attrs[name] ?? ''); return Number.isFinite(n) ? n : fallback }
  const { pitch, roll } = tiltOf(g('accelX', 0), g('accelY', 0), g('accelZ', 1))
  const [p, r] = BUS_SENSORS.mpu6050.quantities
  const readings = [Math.min(p.max, Math.max(p.min, pitch)), Math.min(r.max, Math.max(r.min, roll))]
  return `0x${busAddress('mpu6050', '').toString(16)}, ${describeBus('mpu6050', readings)}`
}

export interface ImportedDiagram { boardId: ArduinoBoard; circuit: Circuit; skipped: string[] }

export function isWokwiDiagram(value: unknown): value is WokwiDiagram {
  return !!value && typeof value === 'object' && Array.isArray((value as WokwiDiagram).parts) && Array.isArray((value as WokwiDiagram).connections)
}

/** Maps a Wokwi board pin name to a ProjectCraft board terminal, or null for pins Studio does not model. */
function boardPinIn(pin: string): string | null {
  if (/^\d+$/.test(pin)) return `D${pin}`
  if (/^D\d+$/.test(pin)) return pin
  if (/^A\d+(\.\d+)?$/.test(pin)) return pin.replace(/\.\d+$/, '')
  if (/^GND(\.\d+)?$/.test(pin)) return 'GND'
  if (/^(5V(\.\d+)?|VIN)$/.test(pin)) return '5V'
  if (pin === '3.3V' || pin === '3V3') return '3V3'
  return null
}

/**
 * The circuit in a Wokwi diagram. Unknown parts and their connections are listed in `skipped`, so the
 * person can see what did not come across. Throws when the diagram has no supported Arduino board.
 */
export function fromWokwiDiagram(diagram: unknown, validPins: Record<ArduinoBoard, string[]>): ImportedDiagram {
  if (!isWokwiDiagram(diagram)) throw new Error('This is not a Wokwi diagram.json: it needs "parts" and "connections" lists.')
  const boardPart = diagram.parts.find(p => Object.values(BOARD_TYPES).includes(p.type))
  if (!boardPart) {
    const mcu = diagram.parts.find(p => /^(board-|wokwi-(esp|pi-pico|attiny|stm|franzininho))/.test(p.type))
    throw new Error(mcu ? `ProjectCraft cannot import a ${mcu.type} project yet. Arduino Uno, Nano and Mega diagrams are supported.` : 'The diagram has no Arduino Uno, Nano or Mega board.')
  }
  const boardId = (Object.entries(BOARD_TYPES).find(([, type]) => type === boardPart.type)![0]) as ArduinoBoard
  const pins = new Set(validPins[boardId])
  const reverse = Object.fromEntries(Object.entries(PART_TYPES).filter(([, type]) => type).map(([kind, type]) => [type, kind as Part['kind']]))
  const skipped: string[] = []
  const ids = new Map<string, string>() // Wokwi id → Studio id
  const parts: Part[] = []
  for (const source of diagram.parts) {
    if (source === boardPart) continue
    const kind = reverse[source.type]
    // A parallel-wired LCD needs six data pins that Studio does not model; only the I2C backpack version comes across.
    if (kind === 'lcd' && source.attrs?.pins !== 'i2c') { skipped.push(`${source.id} (wokwi-lcd1602 wired in parallel; only the I2C version is supported)`); continue }
    if (!kind) { if (source.type !== 'wokwi-breadboard' && !source.type.startsWith('wokwi-breadboard')) skipped.push(`${source.id} (${source.type})`); continue }
    if (parts.length >= 50) { skipped.push(`${source.id} (more than 50 parts)`); continue }
    let id = source.id.toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/^[^a-z]+/, '').slice(0, 40) || kind
    if (id === 'board') id = `${kind}1`
    for (let n = 2; parts.some(p => p.id === id); n++) id = `${id.replace(/\d+$/, '')}${n}`
    ids.set(source.id, id)
    const attrs = source.attrs || {}
    const value = kind === 'resistor' ? ohmsLabel(attrs.value ?? '1000') : kind === 'potentiometer' ? '10 kΩ' : kind === 'servo' ? 'SG90' : kind === 'led' ? (attrs.color || '') : kind === 'lcd' || kind === 'oled' ? `0x${displayAddress(kind, attrs.i2cAddress ?? '').toString(16).toUpperCase()}` : kind === 'light' || kind === 'temperature' || kind === 'distance' ? SENSORS[kind].describe(sensorReading({ id, kind, value: attrs[kind === 'light' ? 'lux' : kind] ?? '' })) : kind === 'mpu6050' ? mpuValue(attrs) : kind === 'gas' ? '0 %' : kind === 'relay' ? (attrs.transistor === 'pnp' ? 'Active Low' : 'Active High') : kind === 'dht22' ? `${SENSORS.dht22.describe(sensorReading({ id, kind, value: attrs.temperature ?? '' }))}, ${describeHumidity(humidityReading({ id, kind, value: `${attrs.humidity ?? ''} %` }))}` : ''
    const label = (attrs.label || LABELS[kind]).replace(/\s+/g, ' ').trim().slice(0, 100) || LABELS[kind]
    // Studio's own layout: two columns to the right of the board, like newly added parts.
    parts.push({ id, kind, label, value, x: 460 + (parts.length % 2) * 150, y: 100 + Math.floor(parts.length / 2) * 150 })
  }
  const kindOf = new Map(parts.map(p => [p.id, p.kind]))
  const terminal = (name: string): string | null => {
    const at = name.indexOf(':')
    if (at < 0) return null
    const id = name.slice(0, at), pin = name.slice(at + 1)
    if (id === boardPart.id) { const t = boardPinIn(pin); return t && pins.has(t) ? `board:${t}` : null }
    const studioId = ids.get(id), kind = studioId ? kindOf.get(studioId) : undefined
    if (!studioId || !kind) return null
    const port = Object.entries(PIN_OUT[kind]).find(([, wokwi]) => wokwi === pin || (kind === 'button' && wokwi[0] === pin[0] && /^[12]\.[lr]$/.test(pin)))?.[0]
    return port && (partPorts[kind] as string[]).includes(port) ? `${studioId}:${port}` : null
  }
  let circuit: Circuit = { parts, nets: [] }
  let unmapped = 0
  for (const connection of diagram.connections) {
    if (!Array.isArray(connection) || typeof connection[0] !== 'string' || typeof connection[1] !== 'string') continue
    const a = terminal(connection[0]), b = terminal(connection[1])
    if (a && b) circuit = connect(circuit, a, b)
    else unmapped++
  }
  if (unmapped) skipped.push(`${unmapped} connection${unmapped === 1 ? '' : 's'} to pins or parts Studio does not model`)
  // Stable, readable net IDs instead of timestamps, and a cap that matches the server's limit.
  circuit = { parts, nets: circuit.nets.slice(0, 100).map((net, i) => ({ ...net, id: `net${i + 1}`, label: net.label || 'Connection' })) }
  return { boardId, circuit, skipped }
}

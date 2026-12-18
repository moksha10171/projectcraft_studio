/** Live behaviour of parts driven by pulse timing. Each status is derived from the trace, never invented. */
import type { Part } from '../project/types'
import { relayActiveLow, type BusSensorWiring, type SensorSupply, type SignalDrive } from './graph'
import { busReadings, describeBus } from './bus-sensors'
import { describeHumidity, humidityReading, isClimate, isModule, SENSORS, sensorReading, type SensorKind } from './sensors'
import { describeSteps, describeStick, encoderSteps, stickOf } from './controls'
import { servoReading, toneFrequency, type Timing } from '../execution/pulses'
import { lcdCharacter, litPixels, oledPath, type DisplayState } from '../execution/i2c'

export interface PartStatus {
  /** Short line shown on the part. */
  text: string
  /** Sentence for assistive technology. */
  description: string
  angle?: number | null
  frequency?: number | null
}

export function signalStatus(part: Part, drive: SignalDrive | undefined, timing: Timing, nowUs: number, running: boolean): PartStatus | null {
  if (!running || !drive) return null
  if (part.kind === 'servo') {
    if (!drive.powered) return { text: `${drive.pin} · unpowered`, description: `Servo signal on ${drive.pin} but no power, so it cannot move`, angle: null }
    const reading = servoReading(timing[drive.pin], nowUs)
    if (reading.state === 'invalid') return { text: `${drive.pin} · bad signal`, description: `Not a servo signal on ${drive.pin}: ${reading.reason}`, angle: null }
    if (reading.angle === null) return { text: `${drive.pin} · no signal`, description: `No servo pulses on ${drive.pin} yet`, angle: null }
    const degrees = Math.round(reading.angle)
    return { text: `${drive.pin} · ${degrees}°${reading.state === 'idle' ? ' held' : ''}`, description: `Servo at ${degrees} degrees, driven by ${drive.pin}`, angle: reading.angle }
  }
  if (part.kind === 'buzzer') {
    const frequency = toneFrequency(timing[drive.pin], nowUs)
    return frequency === null
      ? { text: `${drive.pin} · silent`, description: `Buzzer silent, driven by ${drive.pin}`, frequency }
      : { text: `${drive.pin} · ${Math.round(frequency)} Hz`, description: `Buzzer sounding ${Math.round(frequency)} hertz, driven by ${drive.pin}`, frequency }
  }
  return null
}

/** A relay module is on while its IN pin is high most of the time, or low for an active-low module. Its level is the pin's measured share of time high. */
export function relayStatus(part: Pick<Part, 'value'>, drive: SignalDrive | undefined, level: number | undefined, running: boolean): PartStatus | null {
  if (!running || !drive) return null
  if (!drive.powered) return { text: `${drive.pin} · unpowered`, description: `Relay input on ${drive.pin}, but it cannot switch until VCC is on 5V and GND on GND` }
  const on = ((level ?? 0) >= 0.5) !== relayActiveLow(part.value)
  return { text: `${drive.pin} · ${on ? 'On' : 'Off'}`, description: `Relay ${on ? 'switched on' : 'off'}, driven by ${drive.pin}` }
}

/** Where a joystick points, or how far an encoder has turned. Both are inputs, so they show whether or not the sketch runs. */
export function handStatus(part: Part, controls: Record<string, number>): PartStatus | null {
  if (part.kind === 'joystick') { const text = describeStick(stickOf(part, controls)); return { text, description: `Stick ${text.toLowerCase()}` } }
  if (part.kind === 'encoder') { const text = describeSteps(encoderSteps(part, controls)); return { text, description: `Turned ${text} from the start` } }
  return null
}

/** Horn pointing left at 0 degrees and right at 180 degrees. */
export function ServoBadge({ x, y, angle }: { x: number; y: number; angle: number | null | undefined }) {
  const radians = Math.PI - ((angle ?? 90) * Math.PI) / 180
  return <g aria-hidden="true">
    <circle cx={x} cy={y} r="15" className="servo-body" />
    <line x1={x} y1={y} x2={x + 13 * Math.cos(radians)} y2={y - 13 * Math.sin(radians)} className={angle == null ? 'servo-horn idle' : 'servo-horn'} />
    <circle cx={x} cy={y} r="3" className="servo-hub" />
  </g>
}

export function BuzzerBadge({ x, y, active }: { x: number; y: number; active: boolean }) {
  return <g aria-hidden="true">
    <circle cx={x} cy={y} r="10" className="buzzer-body" /><circle cx={x} cy={y} r="3" className="buzzer-hole" />
    {active && <path d={`M${x + 13} ${y - 7} q6 7 0 14 M${x + 18} ${y - 11} q9 11 0 22`} className="buzzer-waves" />}
  </g>
}

/** What a display part says about itself: the text on the LCD, or how much of the OLED is lit. */
export function displayStatus(state: DisplayState | undefined, problem: string | null, running: boolean): PartStatus | null {
  if (!running) return null
  if (problem) return { text: 'not on the bus', description: problem }
  if (!state) return { text: 'waiting', description: 'No data from the program yet' }
  if (!state.on) return { text: 'display off', description: 'The program has turned the display off' }
  if (state.kind === 'lcd') {
    const lines = state.lines.map(line => line.trimEnd()).filter(Boolean)
    return { text: lines.join(' / ') || 'blank', description: lines.length ? `Shows ${lines.map(line => `"${line}"`).join(' then ')}${state.backlight ? '' : ', backlight off'}` : 'Blank' }
  }
  const lit = litPixels(state)
  return { text: `${lit} px lit`, description: lit ? `${lit} of ${state.width * state.height} pixels lit` : 'Blank' }
}

/** The glass of a 16x2 LCD or a 128x64 (or 128x32) OLED, drawn inside the part at (x, y), 88 units wide. */
export function DisplayScreen({ x, y, kind, state, height }: { x: number; y: number; kind: 'lcd' | 'oled'; state: DisplayState | undefined; height: 64 | 32 }) {
  if (kind === 'lcd') {
    const lcd = state?.kind === 'lcd' ? state : undefined, lit = !!lcd?.on && lcd.backlight
    return <g aria-hidden="true">
      <rect x={x} y={y} width="88" height="30" rx="3" className={lit ? 'display-glass lcd lit' : 'display-glass lcd'} />
      {lcd?.on && lcd.codes.map((row, r) => row.map((code, c) => code === 0x20 ? null
        : <text key={`${r}-${c}`} x={x + 4.3 + c * 5.0} y={y + 12.5 + r * 11} textAnchor="middle" className="lcd-character">{lcdCharacter(code)}</text>))}
      {lcd?.on && lcd.cursor && <rect x={x + 2.1 + lcd.cursor.column * 5.0} y={y + 14.5 + lcd.cursor.row * 11} width="4.4" height="1" className="lcd-cursor" />}
    </g>
  }
  const oled = state?.kind === 'oled' ? state : undefined, tall = (oled?.height ?? height) === 64
  const scale = 88 / 128, top = tall ? y : y + 11
  return <g aria-hidden="true">
    <rect x={x - 1} y={top - 1} width="90" height={(tall ? 44 : 22) + 2} rx="2" className="display-glass oled" />
    {oled?.on && <path d={oledPath(oled)} transform={`translate(${x} ${top}) scale(${scale})`} className="oled-pixels" shapeRendering="crispEdges" />}
  </g>
}

/** A sensor's reading on the part, or why it gives none. Shown whether or not the simulation runs, since the reading is an input. */
/** What an I2C sensor reports, and why the board cannot read it if it is not on the bus. */
export function busStatus(part: Part, wiring: BusSensorWiring, controls: Record<string, number>): PartStatus {
  const reading = describeBus(wiring.kind, busReadings(part, controls))
  if (wiring.problem) return { text: `${reading} · not on the bus`, description: `Set to ${reading}, but the board cannot read it: ${wiring.problem}` }
  return { text: reading, description: `Set to ${reading}, read over I2C at 0x${wiring.address.toString(16).padStart(2, '0')}` }
}

export function sensorStatus(part: Part, supply: SensorSupply | undefined, controls: Record<string, number>): PartStatus {
  const kind = part.kind as SensorKind, celsius = SENSORS[kind].describe(sensorReading(part, controls))
  const reading = isClimate(kind) ? `${celsius}, ${describeHumidity(humidityReading(part, controls))}` : celsius
  const output = kind === 'light' || isModule(kind) ? 'AO' : kind === 'distance' ? 'ECHO' : isClimate(kind) ? 'SDA' : 'OUT'
  if (!supply) return { text: `${reading} · unpowered`, description: `Set to ${reading}, but ${output} gives no reading until VCC is on 5V or 3V3 and GND is on GND` }
  return { text: reading, description: `Set to ${reading}, read on ${output}` }
}

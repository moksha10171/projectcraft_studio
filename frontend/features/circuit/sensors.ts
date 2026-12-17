/**
 * Starter-kit sensor models. Each follows the matching Wokwi part (docs.wokwi.com/parts), so a sketch
 * written for Wokwi reads the same values here:
 * - light: wokwi-photoresistor-sensor, an LDR module. AO falls as light rises; DO goes high when it is dark.
 * - temperature: wokwi-ntc-temperature-sensor, a 10 kΩ NTC divider with β = 3950. OUT is half the supply at 25 °C
 *   and falls as it gets warmer.
 * - motion: wokwi-pir-motion-sensor, a PIR module. OUT is high while it sees motion. A real module (and Wokwi's) holds
 *   OUT high for its delay time, 5 s by default, after the last movement; here OUT follows the Motion switch, so the
 *   learner decides how long the motion lasts.
 * - distance: wokwi-hc-sr04, an ultrasonic ranger. A pulse of at least 10 µs on TRIG makes ECHO go high for 58 µs
 *   per centimetre to the object, after the module's 200 µs burst of sound.
 */
import type { Part } from '../project/types'

export type SensorKind = 'light' | 'temperature' | 'motion' | 'distance'
/** Sensors set with a slider; motion has an on/off switch instead. */
export type SliderSensor = Exclude<SensorKind, 'motion'>
export const isSensor = (kind: Part['kind']): kind is SensorKind => kind === 'light' || kind === 'temperature' || kind === 'motion' || kind === 'distance'

interface SensorSpec { unit: string; min: number; max: number; fallback: number; describe: (reading: number) => string }
export const SENSORS: Record<SensorKind, SensorSpec> = {
  light: { unit: 'lux', min: 0.1, max: 100_000, fallback: 500, describe: lux => `${formatLux(lux)} lux` },
  temperature: { unit: '°C', min: -24, max: 80, fallback: 24, describe: celsius => `${Number(celsius.toFixed(1))} °C` },
  motion: { unit: '(1 for motion, 0 for none)', min: 0, max: 1, fallback: 0, describe: seen => motionSeen(seen) ? 'Motion' : 'No Motion' },
  distance: { unit: 'cm', min: 2, max: 400, fallback: 400, describe: cm => `${Math.round(cm)} cm` },
}

/** The HC-SR04's timing: its burst of eight 40 kHz pulses before ECHO rises, and ECHO's length per centimetre (sound there and back). */
export const ECHO_DELAY_US = 200
export const echoMicros = (cm: number) => Math.round(cm * 58)

/** A motion reading is on or off: 1 while something moves in front of the sensor. */
export const motionSeen = (reading: number) => reading >= 0.5

const formatLux = (lux: number) => lux >= 100 ? String(Math.round(lux)) : String(Number(lux.toPrecision(2)))

/** A sensor's reading: the live control value when there is one, otherwise the number in its value ("500 lux"), otherwise the default. */
export function sensorReading(part: Pick<Part, 'id' | 'kind' | 'value'>, controls: Record<string, number> = {}): number {
  const spec = SENSORS[part.kind as SensorKind]
  const given = controls[part.id] ?? Number.parseFloat(part.value)
  return Number.isFinite(given) ? Math.min(spec.max, Math.max(spec.min, given)) : spec.fallback
}

/** LDR resistance (RL10 = 50 kΩ, γ = 0.7) in a divider with 10 kΩ, as wokwi-photoresistor-sensor computes it. */
export function lightVolts(lux: number, supply = 5): number {
  const resistance = 50_000 * Math.pow(10 / lux, 0.7)
  return supply * resistance / (resistance + 10_000)
}

/** The module's comparator: DO is high while AO is above half the supply, that is below about 100 lux. */
export const lightDark = (lux: number, supply = 5) => lightVolts(lux, supply) > supply / 2

/** NTC divider with β = 3950 and 10 kΩ at 25 °C, as wokwi-ntc-temperature-sensor computes it. */
export function temperatureVolts(celsius: number, supply = 5): number {
  return supply / (1 + Math.exp(-3950 * (1 / (celsius + 273.15) - 1 / 298.15)))
}

/** Slider position (0–1000) for a reading and back. Light uses a log scale, since lux spans six decades. */
export function sliderOf(kind: SliderSensor, reading: number): number {
  const { min, max } = SENSORS[kind]
  const t = kind === 'light' ? Math.log10(reading / min) / Math.log10(max / min) : (reading - min) / (max - min)
  return Math.round(Math.min(1, Math.max(0, t)) * 1000)
}
export function readingOf(kind: SliderSensor, slider: number): number {
  const { min, max } = SENSORS[kind], t = Math.min(1000, Math.max(0, slider)) / 1000
  if (kind === 'light') { const lux = min * Math.pow(max / min, t); return Number(lux.toPrecision(lux >= 100 ? 3 : 2)) }
  const reading = min + (max - min) * t
  return kind === 'distance' ? Math.round(reading) : Math.round(reading * 2) / 2
}

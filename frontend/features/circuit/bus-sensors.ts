/**
 * Sensors on the I2C bus, set with one slider for each quantity they measure:
 * - bme280: a Bosch BME280 module (temperature, humidity and air pressure) at 0x76, or 0x77 with SDO high. Wokwi has
 *   no BME280.
 * - mpu6050: an MPU-6050 accelerometer and gyroscope module (GY-521, wokwi-mpu6050) at 0x68, or 0x69 with AD0 wired
 *   to the supply. Its sliders tilt it; held still, its gyroscope reads zero.
 *
 * The first quantity is set under the part's own id and the others under `<id>:<key>`, as a DHT sensor's humidity is.
 */
import type { Part } from '../project/types'

export type BusSensorKind = 'bme280' | 'mpu6050'
export const isBusSensor = (kind: Part['kind']): kind is BusSensorKind => kind === 'bme280' || kind === 'mpu6050'

export interface Quantity {
  /** '' for the first quantity, which is set under the part's id; otherwise the name after the colon. */
  key: string
  label: string
  unit: string
  min: number
  max: number
  fallback: number
  /** Finds a reading written in the part's value, such as "1003 hPa". */
  pattern: RegExp
  describe: (reading: number) => string
}

const number = '(-?\\d+(?:\\.\\d+)?)'
const tenths = (value: number) => Number(value.toFixed(1))

export const BUS_SENSORS: Record<BusSensorKind, { name: string; addresses: [number, number]; quantities: Quantity[] }> = {
  // The datasheet's operating ranges: −40 to 85 °C, 0 to 100 %, 300 to 1100 hPa.
  bme280: {
    name: 'BME280', addresses: [0x76, 0x77], quantities: [
      { key: '', label: 'Temperature', unit: '°C', min: -40, max: 85, fallback: 24, pattern: new RegExp(`${number}\\s*°\\s*C`, 'i'), describe: c => `${tenths(c)} °C` },
      { key: 'humidity', label: 'Humidity', unit: '%', min: 0, max: 100, fallback: 40, pattern: new RegExp(`${number}\\s*%`), describe: h => `${Math.round(h)} %` },
      { key: 'pressure', label: 'Pressure', unit: 'hPa', min: 300, max: 1100, fallback: 1013, pattern: new RegExp(`${number}\\s*hPa`, 'i'), describe: p => `${Math.round(p)} hPa` },
    ],
  },
  mpu6050: {
    name: 'MPU-6050', addresses: [0x68, 0x69], quantities: [
      { key: '', label: 'Pitch', unit: '°', min: -90, max: 90, fallback: 0, pattern: new RegExp(`pitch\\s*${number}`, 'i'), describe: d => `Pitch ${Math.round(d)}°` },
      { key: 'roll', label: 'Roll', unit: '°', min: -180, max: 180, fallback: 0, pattern: new RegExp(`roll\\s*${number}`, 'i'), describe: d => `Roll ${Math.round(d)}°` },
    ],
  },
}

export const quantityKey = (id: string, quantity: Pick<Quantity, 'key'>) => quantity.key ? `${id}:${quantity.key}` : id

/** Each quantity's reading: the live control, otherwise the reading written in the part's value, otherwise the default. */
export function busReadings(part: Pick<Part, 'id' | 'kind' | 'value'>, controls: Record<string, number> = {}): number[] {
  return BUS_SENSORS[part.kind as BusSensorKind].quantities.map(q => {
    const given = controls[quantityKey(part.id, q)] ?? Number.parseFloat(q.pattern.exec(part.value)?.[1] ?? '')
    return Number.isFinite(given) ? Math.min(q.max, Math.max(q.min, given)) : q.fallback
  })
}

/** "24 °C, 40 %, 1013 hPa" or "Pitch 0°, Roll 0°". */
export const describeBus = (kind: BusSensorKind, readings: number[]) => BUS_SENSORS[kind].quantities.map((q, i) => q.describe(readings[i] ?? q.fallback)).join(', ')

/** Slider positions run from 0 to 1000 across the quantity's range. */
export const busSlider = (q: Quantity, reading: number) => Math.round(Math.min(1, Math.max(0, (reading - q.min) / (q.max - q.min))) * 1000)
export const busReadingOf = (q: Quantity, slider: number) => Math.round((q.min + (q.max - q.min) * Math.min(1000, Math.max(0, slider)) / 1000) * 10) / 10

/** The 7-bit address written in the part's value ("0x77"), otherwise the module's usual one. */
export function busAddress(kind: BusSensorKind, value: string): number {
  const match = /0x([0-9a-f]{1,2})\b/i.exec(value)
  const address = match ? parseInt(match[1], 16) : NaN
  return BUS_SENSORS[kind].addresses.includes(address) ? address : BUS_SENSORS[kind].addresses[0]
}

/**
 * The acceleration a still sensor feels from gravity, in g, when tilted forward by `pitch` and sideways by `roll`
 * degrees from lying flat with its chips up. The usual formulas give the angles back:
 * pitch = atan2(−x, √(y² + z²)), roll = atan2(y, z).
 */
export function tiltAcceleration(pitch: number, roll: number): [x: number, y: number, z: number] {
  const p = pitch * Math.PI / 180, r = roll * Math.PI / 180
  return [-Math.sin(p), Math.cos(p) * Math.sin(r), Math.cos(p) * Math.cos(r)]
}

/** The tilt that gives an acceleration, the inverse of tiltAcceleration. */
export function tiltOf(x: number, y: number, z: number): { pitch: number; roll: number } {
  return { pitch: Math.atan2(-x, Math.hypot(y, z)) * 180 / Math.PI, roll: Math.atan2(y, z) * 180 / Math.PI }
}

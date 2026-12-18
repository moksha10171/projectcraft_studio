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
 * - dht11 and dht22: temperature and humidity sensors on one data pin (wokwi-dht22 for the DHT22; Wokwi has no DHT11).
 *   The board holds the line low to ask for a reading, lets go, and the sensor answers with 40 bits as the datasheets
 *   describe: humidity, temperature and a checksum.
 * - gas, flame, sound, soil and rain: the common sensor modules with an LM393 comparator. The slider sets how much the
 *   module senses, from 0 to 100 %. AO is that share of the supply for gas and sound, and the rest of it for flame, soil
 *   and rain, whose AO falls as they sense more. DO switches at 50 %, where a module's trimmer is set halfway: it goes low
 *   when gas, a flame or rain is sensed, high when it is loud, and high while the soil is dry. Gas follows
 *   wokwi-gas-sensor (AOUT rises with gas, DOUT goes low past its threshold); Wokwi has no flame, sound, soil or rain module.
 */
import type { Part } from '../project/types'

export type SensorKind = 'light' | 'temperature' | 'motion' | 'distance' | 'dht11' | 'dht22' | ModuleKind
/** Sensors set with a slider; motion has an on/off switch instead. A DHT sensor's slider sets its temperature. */
export type SliderSensor = Exclude<SensorKind, 'motion'>
const SENSOR_KINDS = new Set<Part['kind']>(['light', 'temperature', 'motion', 'distance', 'dht11', 'dht22', 'gas', 'flame', 'sound', 'soil', 'rain'])
export const isSensor = (kind: Part['kind']): kind is SensorKind => SENSOR_KINDS.has(kind)
/** Temperature and humidity sensors that answer on one data pin. */
export type ClimateKind = 'dht11' | 'dht22'
export const isClimate = (kind: Part['kind']): kind is ClimateKind => kind === 'dht11' || kind === 'dht22'
/** Sensor modules with an analog output (AO) and a comparator output (DO), set in percent. */
export type ModuleKind = 'gas' | 'flame' | 'sound' | 'soil' | 'rain'
export const isModule = (kind: Part['kind']): kind is ModuleKind => kind in MODULES
/** What each module senses, and whether its AO falls as it senses more. */
export const MODULES: Record<ModuleKind, { senses: string; falls: boolean }> = {
  gas: { senses: 'gas level', falls: false },
  flame: { senses: 'flame strength', falls: true },
  sound: { senses: 'loudness', falls: false },
  soil: { senses: 'soil moisture', falls: true },
  rain: { senses: 'wetness', falls: true },
}
/** A module's AO: its share of the supply, rising or falling with what it senses. */
export function moduleVolts(kind: ModuleKind, percent: number, supply = 5): number {
  const share = Math.min(100, Math.max(0, percent)) / 100
  return supply * (MODULES[kind].falls ? 1 - share : share)
}
/** A module's DO: its comparator pulls it low once the reading passes 50 %, as on the part pages' LM393 modules. */
export const moduleHigh = (percent: number) => percent < 50

interface SensorSpec { unit: string; min: number; max: number; fallback: number; describe: (reading: number) => string }
export const SENSORS: Record<SensorKind, SensorSpec> = {
  light: { unit: 'lux', min: 0.1, max: 100_000, fallback: 500, describe: lux => `${formatLux(lux)} lux` },
  temperature: { unit: '°C', min: -24, max: 80, fallback: 24, describe: celsius => `${Number(celsius.toFixed(1))} °C` },
  motion: { unit: '(1 for motion, 0 for none)', min: 0, max: 1, fallback: 0, describe: seen => motionSeen(seen) ? 'Motion' : 'No Motion' },
  distance: { unit: 'cm', min: 2, max: 400, fallback: 400, describe: cm => `${Math.round(cm)} cm` },
  // The datasheets' measuring ranges: DHT11 0 to 50 °C, DHT22 (AM2302) −40 to 80 °C.
  dht11: { unit: '°C', min: 0, max: 50, fallback: 24, describe: celsius => `${Number(celsius.toFixed(1))} °C` },
  dht22: { unit: '°C', min: -40, max: 80, fallback: 24, describe: celsius => `${Number(celsius.toFixed(1))} °C` },
  gas: { unit: '%', min: 0, max: 100, fallback: 0, describe: percent },
  flame: { unit: '%', min: 0, max: 100, fallback: 0, describe: percent },
  sound: { unit: '%', min: 0, max: 100, fallback: 10, describe: percent },
  soil: { unit: '%', min: 0, max: 100, fallback: 60, describe: percent },
  rain: { unit: '%', min: 0, max: 100, fallback: 0, describe: percent },
}
function percent(share: number) { return `${Math.round(share)} %` }

/** Relative humidity ranges from the datasheets: DHT11 20 to 90 %, DHT22 0 to 100 %. */
export const HUMIDITY: Record<ClimateKind, { min: number; max: number; fallback: number }> = { dht11: { min: 20, max: 90, fallback: 40 }, dht22: { min: 0, max: 100, fallback: 40 } }
/** The control that holds a DHT sensor's humidity, next to its temperature under the part's own id. */
export const humidityKey = (id: string) => `${id}:humidity`
export const describeHumidity = (percent: number) => `${Math.round(percent)} %`
/** A DHT sensor's humidity: the live control, otherwise the percentage in its value ("24 °C, 40 %"), otherwise the default. */
export function humidityReading(part: Pick<Part, 'id' | 'kind' | 'value'>, controls: Record<string, number> = {}): number {
  const { min, max, fallback } = HUMIDITY[part.kind as ClimateKind]
  const given = controls[humidityKey(part.id)] ?? Number.parseFloat(/(-?\d+(?:\.\d+)?)\s*%/.exec(part.value)?.[1] ?? '')
  return Number.isFinite(given) ? Math.min(max, Math.max(min, given)) : fallback
}
export const humiditySlider = (kind: ClimateKind, percent: number) => { const { min, max } = HUMIDITY[kind]; return Math.round(Math.min(1, Math.max(0, (percent - min) / (max - min))) * 1000) }
export const humidityOf = (kind: ClimateKind, slider: number) => { const { min, max } = HUMIDITY[kind]; return Math.round(min + (max - min) * Math.min(1000, Math.max(0, slider)) / 1000) }

/**
 * How long the board must hold the data line low to ask for a reading: at least 18 ms for a DHT11 and 0.8 ms for a
 * DHT22 (AM2302), as their datasheets give. After the board lets go, the sensor waits about 30 µs, then sends.
 */
export const DHT_START_US: Record<ClimateKind, number> = { dht11: 18_000, dht22: 800 }
export const DHT_REPLY_US = 30

/**
 * The five bytes a DHT sensor sends: humidity (two bytes), temperature (two bytes) and their sum's low byte.
 * DHT11: whole percent, then whole degrees and tenths. DHT22: tenths of a percent and tenths of a degree as 16-bit
 * numbers, with the top bit of the temperature set below zero.
 */
export function dhtBytes(kind: ClimateKind, celsius: number, humidity: number): number[] {
  let data: number[]
  if (kind === 'dht11') {
    const tenths = Math.round(Math.max(0, celsius) * 10)
    data = [Math.round(humidity), 0, Math.floor(tenths / 10), tenths % 10]
  } else {
    const rh = Math.round(humidity * 10), t = Math.round(Math.abs(celsius) * 10)
    data = [rh >> 8, rh & 0xff, (t >> 8) | (celsius < 0 ? 0x80 : 0), t & 0xff]
  }
  return [...data, data.reduce((sum, byte) => sum + byte, 0) & 0xff]
}

/**
 * The sensor's reply as levels and how long each lasts, in µs from when the board lets go of the line: low 80 µs and
 * high 80 µs to say it is there, then for each bit low 50 µs and high 26–28 µs for a 0 or 70 µs for a 1, then low
 * 50 µs before it lets go again.
 */
export function dhtWaveform(bytes: number[]): [atUs: number, high: boolean][] {
  const steps: [number, boolean][] = []
  let at = DHT_REPLY_US
  const level = (high: boolean, us: number) => { steps.push([at, high]); at += us }
  level(false, 80); level(true, 80)
  for (const byte of bytes) for (let bit = 7; bit >= 0; bit--) { level(false, 50); level(true, (byte >> bit) & 1 ? 70 : 27) }
  level(false, 50)
  steps.push([at, true])
  return steps
}

/**
 * The DHT replies on one pin of a recorded run, read back from its levels: each reply's last edge and its five
 * bytes when the checksum holds. A bit is a 1 when its high lasts longer than 48 µs, between the 27 and 70 µs sent.
 */
export function dhtReplies(edges: { timeUs: number; value: number }[]): { timeUs: number; bytes: number[] }[] {
  const near = (us: number, expected: number) => Math.abs(us - expected) <= 15
  const replies: { timeUs: number; bytes: number[] }[] = []
  for (let i = 0; i + 83 < edges.length; i++) {
    const [low, high, first] = [edges[i], edges[i + 1], edges[i + 2]]
    if (low.value !== 0 || high.value !== 1 || first.value !== 0 || !near(high.timeUs - low.timeUs, 80) || !near(first.timeUs - high.timeUs, 80)) continue
    const bits: number[] = []
    for (let k = 0; k < 40; k++) {
      const [fall, rise, next] = [edges[i + 2 + 2 * k], edges[i + 3 + 2 * k], edges[i + 4 + 2 * k]]
      if (fall.value !== 0 || rise.value !== 1 || next.value !== 0) break
      bits.push(next.timeUs - rise.timeUs > 48 ? 1 : 0)
    }
    if (bits.length < 40) continue
    const bytes = [0, 1, 2, 3, 4].map(n => bits.slice(n * 8, n * 8 + 8).reduce((byte, bit) => byte * 2 + bit, 0))
    if (((bytes[0] + bytes[1] + bytes[2] + bytes[3]) & 0xff) !== bytes[4]) continue
    replies.push({ timeUs: edges[i + 82].timeUs, bytes })
    i += 82
  }
  return replies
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
  return kind === 'distance' || isModule(kind) ? Math.round(reading) : Math.round(reading * 2) / 2
}

/**
 * I2C sensors on the Uno's TWI bus, next to the displays in i2c.ts:
 * - BME280 (Bosch): temperature, humidity and air pressure, as read by the Adafruit BME280 library.
 * - MPU-6050 (InvenSense): a 3-axis accelerometer and gyroscope, as read by the Adafruit MPU6050 library.
 *
 * Both follow their register maps at the level a sketch can observe: the chip id, reset, the settings registers and
 * the measurement registers, read with the register pointer moving on after each byte. A BME280 reports raw ADC
 * counts that the sketch turns into readings with the chip's calibration constants; the model picks the counts that
 * the datasheet's integer formulas turn back into the reading set on the slider. Noise, filtering and measurement
 * time are not modelled: a measurement is ready as soon as it is asked for.
 */
import type { I2CDevice } from './i2c'
import { tiltAcceleration } from '../circuit/bus-sensors'

/**
 * Calibration constants stored in the chip. The temperature and pressure ones are the worked example in Bosch's
 * BMP280 datasheet (section 3.12); the humidity ones are typical of BME280 modules.
 */
export const BME280_CALIBRATION = {
  T1: 27504, T2: 26435, T3: -1000,
  P1: 36477, P2: -10685, P3: 3024, P4: 2855, P5: 140, P6: -7, P7: 15500, P8: -14600, P9: 6000,
  H1: 75, H2: 370, H3: 0, H4: 309, H5: 50, H6: 30,
}
type Calibration = typeof BME280_CALIBRATION

// Bosch's compensation formulas as the Adafruit library writes them, with C's truncating division and 32-bit products.
const div = (a: number, b: number) => Math.trunc(a / b)

/** t_fine and the temperature in hundredths of a degree for a raw 20-bit temperature count. */
export function bmeTemperature(adcT: number, c: Calibration = BME280_CALIBRATION): { tFine: number; centi: number } {
  const var1 = div((div(adcT, 8) - c.T1 * 2) * c.T2, 2048)
  const x = div(adcT, 16) - c.T1
  const var2 = div(div(x * x, 4096) * c.T3, 16384)
  const tFine = var1 + var2
  return { tFine, centi: div(tFine * 5 + 128, 256) }
}

/** Pressure in 1/256 Pa for a raw 20-bit pressure count, with 64-bit arithmetic. */
export function bmePressure(adcP: number, tFine: number, c: Calibration = BME280_CALIBRATION): number {
  const B = BigInt
  let var1 = B(tFine) - 128000n
  let var2 = var1 * var1 * B(c.P6)
  var2 = var2 + var1 * B(c.P5) * 131072n
  var2 = var2 + B(c.P4) * 34359738368n
  var1 = var1 * var1 * B(c.P3) / 256n + var1 * B(c.P2) * 4096n
  var1 = (140737488355328n + var1) * B(c.P1) / 8589934592n
  if (var1 === 0n) return 0
  let var4 = 1048576n - B(adcP)
  var4 = (var4 * 2147483648n - var2) * 3125n / var1
  var1 = B(c.P9) * (var4 / 8192n) * (var4 / 8192n) / 33554432n
  var2 = B(c.P8) * var4 / 524288n
  return Number((var4 + var1 + var2) / 256n + B(c.P7) * 16n)
}

/** Humidity in 1/1024 % for a raw 16-bit humidity count, with 32-bit arithmetic. */
export function bmeHumidity(adcH: number, tFine: number, c: Calibration = BME280_CALIBRATION): number {
  const mul = Math.imul
  const var1 = tFine - 76800
  let var5 = div((adcH * 16384 - c.H4 * 1048576) - c.H5 * var1 + 16384, 32768)
  const var2a = div(var1 * c.H6, 1024)
  const var3a = div(var1 * c.H3, 2048)
  const var4a = div(mul(var2a, var3a + 32768), 1024) + 2097152
  const var2 = div(mul(var4a, c.H2) + 8192, 16384)
  const var3 = mul(var5, var2)
  const var4 = div(mul(div(var3, 32768), div(var3, 32768)), 128)
  var5 = var3 - div(mul(var4, c.H1), 16)
  var5 = Math.min(419430400, Math.max(0, var5))
  return div(var5, 4096)
}

/** The smallest count in [low, high] whose value reaches the target, for a value that grows with the count. */
function search(low: number, high: number, reaches: (count: number) => boolean): number {
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (reaches(mid)) high = mid
    else low = mid + 1
  }
  return low
}

/** The count or the one before it, whichever gives the closer value. */
const nearest = (count: number, value: (count: number) => number, want: number) =>
  count > 0 && Math.abs(value(count - 1) - want) < Math.abs(value(count) - want) ? count - 1 : count

/** The raw counts a BME280 reports for a reading, chosen so the library's formulas give the reading back. */
export function bmeCounts(celsius: number, humidity: number, hPa: number, c: Calibration = BME280_CALIBRATION) {
  const adcT = search(0, 0xfffff, count => bmeTemperature(count, c).centi >= Math.round(celsius * 100))
  const { tFine } = bmeTemperature(adcT, c)
  const humid = (count: number) => bmeHumidity(count, tFine, c), pressure = (count: number) => bmePressure(count, tFine, c)
  const wantH = humidity * 1024, wantP = hPa * 100 * 256
  const adcH = nearest(search(0, 0xffff, count => humid(count) >= wantH), humid, wantH)
  // Pressure falls as the count rises.
  const adcP = nearest(search(0, 0xfffff, count => pressure(count) <= wantP), pressure, wantP)
  return { adcT, adcP, adcH }
}

/** A device that answers reads and writes of numbered registers, moving the register pointer on after each byte. */
abstract class RegisterDevice implements I2CDevice {
  protected pointer = 0
  private first = false
  constructor(readonly address: number) {}
  begin(write: boolean) { this.first = write }
  end() {}
  write(byte: number) {
    if (this.first) { this.pointer = byte; this.first = false }
    else { this.store(this.pointer, byte); this.pointer = (this.pointer + 1) & 0xff }
    return true
  }
  read() { const value = this.load(this.pointer); this.pointer = (this.pointer + 1) & 0xff; return value & 0xff }
  protected abstract load(register: number): number
  protected abstract store(register: number, value: number): void
}

/** Bosch BME280 at 0x76 (SDO low) or 0x77 (SDO high). */
export class Bme280 extends RegisterDevice {
  private calibration = new Uint8Array(0x100)
  private ctrlHum = 0
  private ctrlMeas = 0
  private config = 0
  private humSetting = 0
  /** The counts the data registers hold; 0x80000 and 0x8000 until the first measurement, as after a reset. */
  private data = { adcT: 0x80000, adcP: 0x80000, adcH: 0x8000 }
  private reading = { celsius: 24, humidity: 40, hPa: 1013.25 }

  constructor(address = 0x76, private readonly constants: Calibration = BME280_CALIBRATION) {
    super(address)
    const c = constants, bytes = this.calibration
    const put16 = (register: number, value: number) => { bytes[register] = value & 0xff; bytes[register + 1] = (value >> 8) & 0xff }
    ;[c.T1, c.T2, c.T3, c.P1, c.P2, c.P3, c.P4, c.P5, c.P6, c.P7, c.P8, c.P9].forEach((value, i) => put16(0x88 + i * 2, value))
    bytes[0xa1] = c.H1
    put16(0xe1, c.H2)
    bytes[0xe3] = c.H3
    bytes[0xe4] = (c.H4 >> 4) & 0xff
    bytes[0xe5] = (c.H4 & 0x0f) | ((c.H5 & 0x0f) << 4)
    bytes[0xe6] = (c.H5 >> 4) & 0xff
    bytes[0xe7] = c.H6 & 0xff
  }

  /** Change what the sensor measures: °C, % relative humidity and hPa. A sensor in normal mode measures it at once. */
  set(celsius: number, humidity: number, hPa: number) {
    this.reading = { celsius, humidity, hPa }
    if ((this.ctrlMeas & 0x03) === 0x03) this.measure()
  }

  private measure() {
    const counts = bmeCounts(this.reading.celsius, this.reading.humidity, this.reading.hPa, this.constants)
    // A measurement with its oversampling set to 0 is skipped and leaves the reset value.
    this.data = { adcT: this.ctrlMeas >> 5 ? counts.adcT : 0x80000, adcP: (this.ctrlMeas >> 2) & 0x07 ? counts.adcP : 0x80000, adcH: this.humSetting ? counts.adcH : 0x8000 }
  }

  protected load(register: number) {
    const { adcT, adcP, adcH } = this.data
    switch (register) {
      case 0xd0: return 0x60 // Chip id.
      case 0xf2: return this.ctrlHum
      case 0xf3: return 0 // Status: never measuring, calibration copied.
      case 0xf4: return this.ctrlMeas
      case 0xf5: return this.config
      case 0xf7: return adcP >> 12
      case 0xf8: return adcP >> 4
      case 0xf9: return (adcP & 0x0f) << 4
      case 0xfa: return adcT >> 12
      case 0xfb: return adcT >> 4
      case 0xfc: return (adcT & 0x0f) << 4
      case 0xfd: return adcH >> 8
      case 0xfe: return adcH
      default: return this.calibration[register]
    }
  }

  protected store(register: number, value: number) {
    if (register === 0xe0 && value === 0xb6) { // Soft reset.
      this.ctrlHum = this.ctrlMeas = this.config = this.humSetting = 0
      this.data = { adcT: 0x80000, adcP: 0x80000, adcH: 0x8000 }
    } else if (register === 0xf2) this.ctrlHum = value & 0x07
    else if (register === 0xf5) this.config = value & 0xfd
    else if (register === 0xf4) {
      this.ctrlMeas = value
      this.humSetting = this.ctrlHum // ctrl_hum takes effect when ctrl_meas is written.
      const mode = value & 0x03
      if (mode === 0x01 || mode === 0x02) { this.measure(); this.ctrlMeas &= ~0x03 } // Forced: one measurement, then sleep.
      else if (mode === 0x03) this.measure()
    }
  }
}

/** Standard gravity in m/s², as the Adafruit Unified Sensor library defines it. */
export const GRAVITY = 9.80665

/** InvenSense MPU-6050 at 0x68 (AD0 low) or 0x69 (AD0 high), held still: the gyroscope reads zero. */
export class Mpu6050 extends RegisterDevice {
  private registers = new Uint8Array(0x80)
  private reading = { pitch: 0, roll: 0, celsius: 24 }

  constructor(address = 0x68) { super(address); this.reset() }

  private reset() { this.registers.fill(0); this.registers[0x6b] = 0x40 } // Asleep after power-up or reset.

  /** Change how the sensor is tilted, in degrees, and its temperature in °C. */
  set(pitch: number, roll: number, celsius = this.reading.celsius) { this.reading = { pitch, roll, celsius } }

  /** The 14 measurement bytes from 0x3B: acceleration, temperature and rotation, high byte first. */
  private sample(): number[] {
    const lsbPerG = 16384 >> ((this.registers[0x1c] >> 3) & 0x03)
    const clamp = (value: number) => Math.max(-32768, Math.min(32767, Math.round(value)))
    const acceleration = tiltAcceleration(this.reading.pitch, this.reading.roll).map(g => clamp(g * lsbPerG))
    const temperature = clamp((this.reading.celsius - 36.53) * 340)
    return [...acceleration, temperature, 0, 0, 0].flatMap(word => [(word >> 8) & 0xff, word & 0xff])
  }

  protected load(register: number) {
    if (register === 0x75) return 0x68 // WHO_AM_I holds the AD0-low address whatever AD0 is.
    if (register >= 0x3b && register <= 0x48) return this.registers[0x6b] & 0x40 ? 0 : this.sample()[register - 0x3b]
    return this.registers[register & 0x7f]
  }

  protected store(register: number, value: number) {
    if (register === 0x6b && value & 0x80) { this.reset(); return } // DEVICE_RESET clears itself.
    if (register === 0x68 || register === 0x75 || (register >= 0x3b && register <= 0x60)) return // Signal path reset and read-only registers.
    this.registers[register & 0x7f] = value
  }
}

export type BusSensor = Bme280 | Mpu6050

/** Give a sensor the readings from its sliders, in the order BUS_SENSORS lists its quantities. */
export function setReadings(sensor: BusSensor, readings: number[]) {
  if (sensor instanceof Bme280) sensor.set(readings[0], readings[1], readings[2])
  else sensor.set(readings[0], readings[1])
}

/** A fresh sensor for one part of the circuit. */
export function createBusSensor(spec: { kind: 'bme280' | 'mpu6050'; address: number; readings: number[] }): BusSensor {
  const sensor = spec.kind === 'bme280' ? new Bme280(spec.address) : new Mpu6050(spec.address)
  setReadings(sensor, spec.readings)
  return sensor
}

import assert from 'node:assert/strict'
import test from 'node:test'
import { busReadings, busReadingOf, busSlider, BUS_SENSORS, describeBus, tiltAcceleration, tiltOf } from '../features/circuit/bus-sensors'
import { busSensorSpecs, busSensorWiring, displayWiring } from '../features/circuit/graph'
import { Bme280, bmeHumidity, bmePressure, bmeTemperature, createBusSensor, GRAVITY, Mpu6050, setReadings } from '../features/execution/i2c-sensors'
import type { I2CDevice } from '../features/execution/i2c'
import { fromWokwiDiagram, toWokwiDiagram } from '../features/project/wokwi'
import type { Circuit, ProjectContent } from '../features/project/types'

// What a register read and write look like on the bus: the register number, then the bytes.
function writeRegister(device: I2CDevice, register: number, ...values: number[]) {
  device.begin(true); device.write(register); for (const value of values) device.write(value); device.end()
}
function readRegisters(device: I2CDevice, register: number, count: number): number[] {
  device.begin(true); device.write(register); device.begin(false)
  const bytes = Array.from({ length: count }, () => device.read()); device.end()
  return bytes
}

/** The Adafruit BME280 library's begin(), readCoefficients() and readTemperature/Pressure/Humidity(), as it reads the chip. */
function bmeLibrary(device: I2CDevice) {
  const u16 = (register: number) => { const [lo, hi] = readRegisters(device, register, 2); return lo | (hi << 8) }
  const s16 = (register: number) => (u16(register) << 16) >> 16
  const s8 = (value: number) => (value << 24) >> 24
  assert.equal(readRegisters(device, 0xd0, 1)[0], 0x60, 'chip id')
  writeRegister(device, 0xe0, 0xb6)
  assert.equal(readRegisters(device, 0xf3, 1)[0] & 0x01, 0, 'calibration copied')
  const c = {
    T1: u16(0x88), T2: s16(0x8a), T3: s16(0x8c),
    P1: u16(0x8e), P2: s16(0x90), P3: s16(0x92), P4: s16(0x94), P5: s16(0x96), P6: s16(0x98), P7: s16(0x9a), P8: s16(0x9c), P9: s16(0x9e),
    H1: readRegisters(device, 0xa1, 1)[0], H2: s16(0xe1), H3: readRegisters(device, 0xe3, 1)[0],
    H4: (s8(readRegisters(device, 0xe4, 1)[0]) << 4) | (readRegisters(device, 0xe5, 1)[0] & 0x0f),
    H5: (s8(readRegisters(device, 0xe6, 1)[0]) << 4) | (readRegisters(device, 0xe5, 1)[0] >> 4),
    H6: s8(readRegisters(device, 0xe7, 1)[0]),
  }
  // setSampling() defaults: sleep, then humidity x16, no filter, then temperature and pressure x16 in normal mode.
  writeRegister(device, 0xf4, 0x00); writeRegister(device, 0xf2, 0x05); writeRegister(device, 0xf5, 0x00); writeRegister(device, 0xf4, 0xb7)
  return {
    read() {
      const [p1, p2, p3, t1, t2, t3, h1, h2] = readRegisters(device, 0xf7, 8) // One burst read, as many sketches do.
      const adcP = ((p1 << 16) | (p2 << 8) | p3) >> 4, adcT = ((t1 << 16) | (t2 << 8) | t3) >> 4, adcH = (h1 << 8) | h2
      const { tFine, centi } = bmeTemperature(adcT, c)
      return { celsius: centi / 100, humidity: bmeHumidity(adcH, tFine, c) / 1024, hPa: bmePressure(adcP, tFine, c) / 256 / 100, adcH }
    },
  }
}

test('the BME280 compensation matches the worked example in Bosch\'s datasheet', () => {
  const { tFine, centi } = bmeTemperature(519888)
  assert.equal(centi, 2508)
  assert.ok(Math.abs(bmePressure(415148, tFine) / 256 - 100653.27) < 0.1)
})

test('the Adafruit BME280 library reads back the readings on the sliders', () => {
  const bme = new Bme280(0x76), library = bmeLibrary(bme)
  for (const [celsius, humidity, hPa] of [[24, 40, 1013], [-40, 0, 300], [85, 100, 1100], [21.53, 55.5, 1003.7], [-12.3, 72.5, 870]]) {
    bme.set(celsius, humidity, hPa)
    const read = library.read()
    assert.equal(read.celsius, celsius)
    assert.ok(Math.abs(read.humidity - humidity) < 0.01, `${read.humidity} % for ${humidity} %`)
    assert.ok(Math.abs(read.hPa - hPa) < 0.01, `${read.hPa} hPa for ${hPa} hPa`)
  }
})

test('the BME280 measures once in forced mode and skips a quantity with no oversampling', () => {
  const bme = new Bme280(0x77)
  assert.deepEqual(readRegisters(bme, 0xf7, 8), [0x80, 0, 0, 0x80, 0, 0, 0x80, 0], 'reset values before the first measurement')
  bme.set(20, 50, 1000)
  writeRegister(bme, 0xf2, 0x00) // Humidity skipped.
  writeRegister(bme, 0xf4, 0x25) // Temperature and pressure x1, forced.
  assert.equal(readRegisters(bme, 0xf4, 1)[0] & 0x03, 0, 'back to sleep after the measurement')
  const first = readRegisters(bme, 0xf7, 8)
  assert.deepEqual(first.slice(6), [0x80, 0], 'humidity left at its reset value')
  bme.set(30, 50, 1000)
  assert.deepEqual(readRegisters(bme, 0xf7, 8), first, 'a sleeping sensor keeps its last measurement')
  writeRegister(bme, 0xe0, 0xb6)
  assert.deepEqual(readRegisters(bme, 0xf4, 1), [0], 'soft reset clears the settings')
})

/** The Adafruit MPU6050 library's begin() and getEvent(), as it talks to the chip. */
function mpuLibrary(device: I2CDevice) {
  assert.equal(readRegisters(device, 0x75, 1)[0], 0x68, 'WHO_AM_I')
  writeRegister(device, 0x6b, readRegisters(device, 0x6b, 1)[0] | 0x80) // DEVICE_RESET
  assert.equal(readRegisters(device, 0x6b, 1)[0] & 0x80, 0, 'reset bit clears itself')
  writeRegister(device, 0x68, 0x07)
  writeRegister(device, 0x19, 0x00)
  writeRegister(device, 0x1a, 0x00)
  writeRegister(device, 0x1b, 0x08) // ±500 °/s
  writeRegister(device, 0x1c, 0x00) // ±2 g
  writeRegister(device, 0x6b, 0x01) // Awake, gyro clock.
  return {
    read() {
      const bytes = readRegisters(device, 0x3b, 14)
      const words = Array.from({ length: 7 }, (_, i) => ((bytes[i * 2] << 8 | bytes[i * 2 + 1]) << 16) >> 16)
      const scale = [16384, 8192, 4096, 2048][(readRegisters(device, 0x1c, 1)[0] >> 3) & 3]
      return { acceleration: words.slice(0, 3).map(w => w / scale * GRAVITY), celsius: words[3] / 340 + 36.53, rotation: words.slice(4) }
    },
  }
}

test('the MPU-6050 reads its tilt back through the Adafruit MPU6050 library', () => {
  const mpu = new Mpu6050(0x69)
  assert.deepEqual(readRegisters(mpu, 0x3b, 6), [0, 0, 0, 0, 0, 0], 'asleep after power-up')
  const library = mpuLibrary(mpu)
  mpu.set(30, -45, 22)
  const { acceleration, celsius, rotation } = library.read()
  const [x, y, z] = acceleration
  assert.ok(Math.abs(Math.hypot(x, y, z) - GRAVITY) < 0.01, 'still: it feels 1 g')
  const tilt = tiltOf(x, y, z)
  assert.ok(Math.abs(tilt.pitch - 30) < 0.1 && Math.abs(tilt.roll + 45) < 0.1, JSON.stringify(tilt))
  assert.ok(Math.abs(celsius - 22) < 0.01)
  assert.deepEqual(rotation, [0, 0, 0])
  writeRegister(mpu, 0x1c, 0x18) // ±16 g: 2048 counts per g.
  mpu.set(0, 0)
  assert.deepEqual(readRegisters(mpu, 0x3f, 2), [0x08, 0x00])
})

test('sliders, readings in the part value, and tilt conversions agree', () => {
  const [temperature, humidity, pressure] = BUS_SENSORS.bme280.quantities
  assert.deepEqual(busReadings({ id: 'env', kind: 'bme280', value: '0x76, 18.5 °C, 61 %, 995 hPa' }), [18.5, 61, 995])
  assert.deepEqual(busReadings({ id: 'env', kind: 'bme280', value: '0x76' }, { env: 30, 'env:pressure': 2000 }), [30, 40, 1100], 'controls win, out of range is clamped')
  assert.equal(busReadingOf(temperature, busSlider(temperature, 21)), 21)
  assert.equal(busReadingOf(humidity, 1000), 100)
  assert.equal(busReadingOf(pressure, 0), 300)
  assert.equal(describeBus('mpu6050', [12.4, -30]), 'Pitch 12°, Roll -30°')
  assert.deepEqual(busReadings({ id: 'imu', kind: 'mpu6050', value: '0x68, Pitch 12°, Roll -30°' }), [12, -30])
  const back = tiltOf(...tiltAcceleration(-60, 120))
  assert.ok(Math.abs(back.pitch + 60) < 1e-9 && Math.abs(back.roll - 120) < 1e-9)
  const sensor = createBusSensor({ kind: 'mpu6050', address: 0x68, readings: [0, 0] })
  setReadings(sensor, [90, 0])
  assert.ok(sensor instanceof Mpu6050)
})

test('an I2C sensor needs the bus and power, takes AD0 for its address and must not clash', () => {
  const parts: Circuit['parts'] = [
    { id: 'env', kind: 'bme280', label: 'BME280 Sensor', x: 0, y: 0, value: '0x77, 21 °C' },
    { id: 'imu', kind: 'mpu6050', label: 'MPU-6050 Sensor', x: 0, y: 0, value: '0x68' },
  ]
  const bus = (id: string) => [
    { id: `${id}a`, label: '', terminals: ['board:A4', `${id}:SDA`] }, { id: `${id}b`, label: '', terminals: ['board:A5', `${id}:SCL`] },
    { id: `${id}v`, label: '', terminals: ['board:5V', `${id}:VCC`] }, { id: `${id}g`, label: '', terminals: ['board:GND', `${id}:GND`] },
  ]
  const circuit: Circuit = { parts, nets: [...bus('env'), ...bus('imu')] }
  assert.deepEqual(busSensorWiring(circuit, 'uno'), { env: { kind: 'bme280', address: 0x77, problem: null }, imu: { kind: 'mpu6050', address: 0x68, problem: null } })
  assert.deepEqual(busSensorSpecs(circuit, 'uno', { 'env:humidity': 70 }), [
    { id: 'env', kind: 'bme280', address: 0x77, readings: [21, 70, 1013] },
    { id: 'imu', kind: 'mpu6050', address: 0x68, readings: [0, 0] },
  ])
  const raised: Circuit = { parts, nets: [...bus('env'), ...bus('imu'), { id: 'ad0', label: '', terminals: ['board:3V3', 'imu:AD0'] }] }
  assert.equal(busSensorWiring(raised, 'uno').imu.address, 0x69)
  assert.equal(busSensorWiring({ parts, nets: bus('env') }, 'uno').imu.problem, 'Connect SDA to A4, SCL to A5, VCC to 5V, GND to GND')
  assert.equal(busSensorWiring(circuit, 'nano').env.problem, 'I2C sensors run in the Uno simulation only')
  // A display at the sensor's address loses the bus to the part placed first.
  const lcd = { id: 'lcd1', kind: 'lcd' as const, label: 'LCD 16x2', x: 0, y: 0, value: '0x68' }
  const crowded: Circuit = { parts: [...parts, lcd], nets: [...circuit.nets, ...bus('lcd1')] }
  assert.equal(displayWiring(crowded, 'uno').lcd1.problem, 'imu already uses address 0x68')
})

test('an MPU-6050 goes to Wokwi and back with its tilt; a BME280 cannot go', () => {
  const content = {
    boardId: 'uno', files: [], dependencies: [],
    circuit: { parts: [{ id: 'imu', kind: 'mpu6050', label: 'MPU-6050 Sensor', x: 460, y: 100, value: '0x68, Pitch 30°, Roll 0°' }], nets: [{ id: 'n', label: '', terminals: ['board:A4', 'imu:SDA'] }] },
  } as unknown as ProjectContent
  const diagram = toWokwiDiagram(content)
  const part = diagram.parts.find(p => p.id === 'imu')!
  assert.equal(part.type, 'wokwi-mpu6050')
  assert.deepEqual(part.attrs, { accelX: '-0.5', accelY: '0', accelZ: '0.866' })
  assert.deepEqual(diagram.connections[0].slice(0, 2), ['board:A4', 'imu:SDA'])
  const back = fromWokwiDiagram(diagram, { uno: ['A4', 'A5', '5V', 'GND'], nano: [], mega: [] })
  assert.equal(back.circuit.parts[0].value, '0x68, Pitch 30°, Roll 0°')
  assert.deepEqual(back.circuit.nets[0].terminals, ['board:A4', 'imu:SDA'])
  const bme = { ...content, circuit: { parts: [{ id: 'env', kind: 'bme280', label: 'BME280 Sensor', x: 0, y: 0, value: '0x76' }], nets: [] } } as unknown as ProjectContent
  assert.throws(() => toWokwiDiagram(bme), /Wokwi has no BME280/)
})

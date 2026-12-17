import test from 'node:test'
import assert from 'node:assert/strict'
import { analogInputs, digitalInputs, drivenPins, rangers, sensorSupplies } from '../features/circuit/graph'
import { lightDark, lightVolts, readingOf, sensorReading, sliderOf, temperatureVolts } from '../features/circuit/sensors'
import { fromWokwiDiagram, toWokwiDiagram } from '../features/project/wokwi'
import type { Circuit, ProjectContent } from '../features/project/types'

const near = (actual: number, expected: number, tolerance = 0.01) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`)

test('the light model matches the voltages of Wokwi\'s photoresistor module', () => {
  // Wokwi's table for a 5 V module: 0.1 lux 4.96 V, 10 lux 4.17 V, 100 lux 2.50 V, 1000 lux 0.83 V, 100000 lux 0.04 V.
  for (const [lux, volts] of [[0.1, 4.96], [10, 4.17], [100, 2.5], [1000, 0.83], [100_000, 0.04]]) near(lightVolts(lux), volts)
  assert.equal(lightDark(50), true)
  assert.equal(lightDark(500), false)
  near(lightVolts(100, 3.3), 1.65)
})

test('the temperature model is half the supply at 25 °C and falls as it warms, like Wokwi\'s NTC module', () => {
  near(temperatureVolts(25), 2.5, 1e-9)
  assert.ok(temperatureVolts(40) < temperatureVolts(25) && temperatureVolts(0) > temperatureVolts(25))
  // The conversion that Wokwi's example sketch uses gives the temperature back from the 10-bit reading.
  for (const celsius of [-20, 0, 24, 60, 80]) {
    const raw = Math.round(temperatureVolts(celsius) / 5 * 1023)
    const back = 1 / (Math.log(1 / (1023 / raw - 1)) / 3950 + 1 / 298.15) - 273.15
    near(back, celsius, 0.6)
  }
})

const sensors = (extra: Circuit['nets'] = []): Circuit => ({
  parts: [
    { id: 'ldr', kind: 'light', label: 'Light Sensor', x: 0, y: 0, value: '500 lux' },
    { id: 'ntc', kind: 'temperature', label: 'Temperature Sensor', x: 0, y: 0, value: '24 °C' },
  ],
  nets: [
    { id: 'v', label: '', terminals: ['board:5V', 'ldr:VCC', 'ntc:VCC'] },
    { id: 'g', label: '', terminals: ['board:GND', 'ldr:GND', 'ntc:GND'] },
    { id: 'a0', label: '', terminals: ['board:A0', 'ldr:AO'] },
    { id: 'a1', label: '', terminals: ['board:A1', 'ntc:OUT'] },
    { id: 'd2', label: '', terminals: ['board:D2', 'ldr:DO'] },
    ...extra,
  ],
})

test('powered sensors drive their analog pins from the value, then from the live reading', () => {
  const circuit = sensors()
  const start = analogInputs(circuit)
  near(start[0], lightVolts(500), 0.001)
  near(start[1], temperatureVolts(24), 0.001)
  const live = analogInputs(circuit, { ldr: 10, ntc: 60 })
  near(live[0], 4.167, 0.001)
  assert.ok(live[1] < start[1])
  assert.deepEqual(digitalInputs(circuit, new Set(), {}), { 2: false })
  assert.deepEqual(digitalInputs(circuit, new Set(), { ldr: 5 }), { 2: true })
})

test('a sensor without power gives no reading', () => {
  const circuit = sensors()
  const unpowered: Circuit = { ...circuit, nets: circuit.nets.filter(n => n.id !== 'g') }
  assert.deepEqual(analogInputs(unpowered), {})
  assert.deepEqual(digitalInputs(unpowered, new Set()), {})
  assert.deepEqual(Object.keys(sensorSupplies(circuit)), ['ldr', 'ntc'])
})

test('a sensor on 3V3 scales its output to that supply', () => {
  const circuit = sensors()
  const low: Circuit = { ...circuit, nets: circuit.nets.map(n => n.id === 'v' ? { ...n, terminals: ['board:3V3', 'ldr:VCC', 'ntc:VCC'] } : n) }
  near(analogInputs(low, { ntc: 25 })[1], 1.65, 0.001)
})

test('readings come from the value, are kept in range, and round-trip through the slider', () => {
  assert.equal(sensorReading({ id: 'a', kind: 'light', value: '' }), 500)
  assert.equal(sensorReading({ id: 'a', kind: 'light', value: '1e9 lux' }), 100_000)
  assert.equal(sensorReading({ id: 'a', kind: 'temperature', value: '31.5 °C' }), 31.5)
  assert.equal(sensorReading({ id: 'a', kind: 'temperature', value: '31.5 °C' }, { a: -40 }), -24)
  for (const lux of [0.1, 1, 100, 500, 100_000]) near(readingOf('light', sliderOf('light', lux)) / lux, 1, 0.02)
  for (const celsius of [-24, 0, 24.5, 80]) assert.equal(readingOf('temperature', sliderOf('temperature', celsius)), celsius)
})

test('sensors go to Wokwi as its photoresistor and NTC modules and come back with their readings', () => {
  const content: ProjectContent = { boardId: 'uno', files: [], dependencies: [], circuit: sensors() } as unknown as ProjectContent
  const diagram = toWokwiDiagram(content)
  const ldr = diagram.parts.find(p => p.id === 'ldr')!, ntc = diagram.parts.find(p => p.id === 'ntc')!
  assert.equal(ldr.type, 'wokwi-photoresistor-sensor')
  assert.deepEqual(ldr.attrs, { lux: '500' })
  assert.equal(ntc.type, 'wokwi-ntc-temperature-sensor')
  assert.deepEqual(ntc.attrs, { temperature: '24' })
  assert.ok(diagram.connections.some(c => c[0] === 'board:A1' && c[1] === 'ntc:OUT'))
  const back = fromWokwiDiagram(diagram, { uno: ['D2', 'A0', 'A1', '5V', 'GND', '3V3'], nano: [], mega: [] })
  assert.deepEqual(back.skipped, [])
  assert.deepEqual(back.circuit.parts.map(p => [p.id, p.kind, p.value]), [['ldr', 'light', '500 lux'], ['ntc', 'temperature', '24 °C']])
  assert.equal(back.circuit.nets.length, 5)
})

test('a motion sensor drives its pin high while it sees motion, and is a Wokwi PIR module', () => {
  const circuit: Circuit = { parts: [{ id: 'pir', kind: 'motion', label: 'Motion Sensor', x: 0, y: 0, value: '' }], nets: [
    { id: 'v', label: '', terminals: ['board:5V', 'pir:VCC'] }, { id: 'g', label: '', terminals: ['board:GND', 'pir:GND'] }, { id: 'o', label: '', terminals: ['board:D3', 'pir:OUT', 'board:A2'] }] }
  assert.deepEqual(digitalInputs(circuit, new Set()), { 3: false })
  assert.deepEqual(digitalInputs(circuit, new Set(), { pir: 1 }), { 3: true })
  assert.deepEqual(drivenPins(circuit), [3])
  assert.deepEqual(analogInputs(circuit, { pir: 1 }), { 2: 5 })
  const content = { boardId: 'uno', files: [], dependencies: [], circuit } as unknown as ProjectContent
  const diagram = toWokwiDiagram(content)
  assert.equal(diagram.parts.find(p => p.id === 'pir')!.type, 'wokwi-pir-motion-sensor')
  const back = fromWokwiDiagram(diagram, { uno: ['D3', 'A2', '5V', 'GND'], nano: [], mega: [] })
  assert.deepEqual(back.circuit.parts.map(p => p.kind), ['motion'])
  assert.deepEqual(back.skipped, [])
})

test('a distance sensor needs power and TRIG and ECHO on digital pins, and is a Wokwi HC-SR04', () => {
  const circuit: Circuit = { parts: [{ id: 'sonar', kind: 'distance', label: 'Distance Sensor', x: 0, y: 0, value: '120 cm' }], nets: [
    { id: 'v', label: '', terminals: ['board:5V', 'sonar:VCC'] }, { id: 'g', label: '', terminals: ['board:GND', 'sonar:GND'] },
    { id: 't', label: '', terminals: ['board:D9', 'sonar:TRIG'] }, { id: 'e', label: '', terminals: ['board:D8', 'sonar:ECHO'] }] }
  assert.deepEqual(rangers(circuit), [{ trig: 9, echo: 8, cm: 120 }])
  assert.deepEqual(rangers(circuit, { sonar: 900 }), [{ trig: 9, echo: 8, cm: 400 }], 'kept to the 2 to 400 cm range')
  assert.deepEqual(drivenPins(circuit), [8])
  assert.deepEqual(digitalInputs(circuit, new Set()), {}, 'ECHO is a timed pulse from the engine, not a level')
  assert.deepEqual(analogInputs(circuit), {})
  assert.deepEqual(rangers({ ...circuit, nets: circuit.nets.filter(n => n.id !== 'v') }), [], 'unpowered')
  assert.deepEqual(rangers({ ...circuit, nets: circuit.nets.filter(n => n.id !== 'e') }), [], 'ECHO not wired')
  assert.equal(readingOf('distance', sliderOf('distance', 120)), 120)
  const content = { boardId: 'uno', files: [], dependencies: [], circuit } as unknown as ProjectContent
  const diagram = toWokwiDiagram(content)
  const part = diagram.parts.find(p => p.id === 'sonar')!
  assert.equal(part.type, 'wokwi-hc-sr04')
  assert.equal(part.attrs?.distance, '120')
  const back = fromWokwiDiagram(diagram, { uno: ['D8', 'D9', '5V', 'GND'], nano: [], mega: [] })
  assert.deepEqual(back.circuit.parts.map(p => [p.kind, p.value]), [['distance', '120 cm']])
  assert.deepEqual(rangers(back.circuit), [{ trig: 9, echo: 8, cm: 120 }])
})

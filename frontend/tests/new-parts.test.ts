import test from 'node:test'
import assert from 'node:assert/strict'
import { analogInputs, digitalInputs, drivenPins, encoders, relayActiveLow, signalDrives } from '../features/circuit/graph'
import { moduleHigh, moduleVolts, sensorReading } from '../features/circuit/sensors'
import { describeSteps, describeStick, stickOf, stickVolts, verticalKey } from '../features/circuit/controls'
import { PART_CATALOG } from '../features/circuit/parts'
import { fromWokwiDiagram, toWokwiDiagram } from '../features/project/wokwi'
import type { Circuit, ProjectContent } from '../features/project/types'

const near = (actual: number, expected: number, tolerance = 0.001) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`)
const net = (id: string, ...terminals: string[]) => ({ id, label: '', terminals })

test('gas and sound modules raise AO as they sense more; flame, soil and rain modules lower it', () => {
  near(moduleVolts('gas', 0), 0)
  near(moduleVolts('gas', 100), 5)
  near(moduleVolts('flame', 0), 5)
  near(moduleVolts('soil', 100), 0)
  near(moduleVolts('rain', 25, 3.3), 3.3 * 0.75)
  // DO is high at rest and goes low once the reading passes 50 %.
  assert.equal(moduleHigh(10), true)
  assert.equal(moduleHigh(80), false)
  assert.equal(sensorReading({ id: 's', kind: 'soil', value: '' }), 60)
  assert.equal(sensorReading({ id: 's', kind: 'sound', value: '' }), 10)
  assert.equal(sensorReading({ id: 's', kind: 'rain', value: '' }, { s: 140 }), 100)
})

const modules = (): Circuit => ({
  parts: [
    { id: 'mq', kind: 'gas', label: 'Gas Sensor', x: 0, y: 0, value: '0 %' },
    { id: 'soil', kind: 'soil', label: 'Soil Moisture Sensor', x: 0, y: 0, value: '60 %' },
  ],
  nets: [
    net('v', 'board:5V', 'mq:VCC', 'soil:VCC'),
    net('g', 'board:GND', 'mq:GND', 'soil:GND'),
    net('a0', 'board:A0', 'mq:AO'),
    net('a1', 'board:A1', 'soil:AO'),
    net('d4', 'board:D4', 'mq:DO'),
    net('d5', 'board:D5', 'soil:DO'),
  ],
})

test('powered modules drive AO and DO from their reading, and none without power', () => {
  const circuit = modules()
  const start = analogInputs(circuit)
  near(start[0], 0)
  near(start[1], 2)
  near(analogInputs(circuit, { mq: 50, soil: 20 })[0], 2.5)
  assert.deepEqual(digitalInputs(circuit, new Set()), { 4: true, 5: false })
  assert.deepEqual(digitalInputs(circuit, new Set(), { mq: 90, soil: 10 }), { 4: false, 5: true })
  assert.deepEqual(drivenPins(circuit).sort(), [4, 5])
  const unpowered: Circuit = { ...circuit, nets: circuit.nets.filter(n => n.id !== 'g') }
  assert.deepEqual(analogInputs(unpowered), {})
  assert.deepEqual(digitalInputs(unpowered, new Set()), {})
})

const joystick = (power = true): Circuit => ({
  parts: [{ id: 'js', kind: 'joystick', label: 'Joystick', x: 0, y: 0, value: '' }],
  nets: [
    ...(power ? [net('v', 'board:5V', 'js:VCC'), net('g', 'board:GND', 'js:GND')] : []),
    net('h', 'board:A0', 'js:HORZ'),
    net('vt', 'board:A1', 'js:VERT'),
    net('s', 'board:D2', 'js:SEL'),
  ],
})

test('a joystick reads half the supply when centred, HORZ falls to the right and VERT rises upwards', () => {
  assert.deepEqual(stickOf({ id: 'js' }), { horizontal: 50, vertical: 50 })
  assert.deepEqual(stickVolts({ horizontal: 50, vertical: 50 }), { HORZ: 2.5, VERT: 2.5 })
  assert.equal(describeStick({ horizontal: 50, vertical: 50 }), 'Centred')
  const centred = analogInputs(joystick())
  near(centred[0], 2.5)
  near(centred[1], 2.5)
  const moved = analogInputs(joystick(), { js: 100, [verticalKey('js')]: 0 })
  near(moved[0], 0)
  near(moved[1], 0)
  assert.deepEqual(stickOf({ id: 'js' }, { js: 180, [verticalKey('js')]: -5 }), { horizontal: 100, vertical: 0 })
  assert.deepEqual(analogInputs(joystick(false)), {})
})

test('pressing the stick joins SEL to GND, so the pin reads low', () => {
  assert.deepEqual(digitalInputs(joystick(), new Set()), { 2: true })
  assert.deepEqual(digitalInputs(joystick(), new Set(['js'])), { 2: false })
})

test('an encoder needs CLK and DT on two digital pins, and reports the clicks turned', () => {
  const circuit: Circuit = {
    parts: [{ id: 'knob', kind: 'encoder', label: 'Rotary Encoder', x: 0, y: 0, value: '' }],
    nets: [net('c', 'board:D2', 'knob:CLK'), net('d', 'board:D3', 'knob:DT'), net('s', 'board:D4', 'knob:SW'), net('g', 'board:GND', 'knob:GND')],
  }
  assert.deepEqual(encoders(circuit), [{ clk: 2, dt: 3, steps: 0 }])
  assert.deepEqual(encoders(circuit, { knob: -3 }), [{ clk: 2, dt: 3, steps: -3 }])
  assert.ok([2, 3].every(pin => drivenPins(circuit).includes(pin)))
  assert.deepEqual(digitalInputs(circuit, new Set(['knob'])), { 4: false })
  assert.equal(describeSteps(3), '+3 clicks')
  assert.equal(describeSteps(-1), '-1 click')
  const shared: Circuit = { ...circuit, nets: [net('c', 'board:D2', 'knob:CLK', 'knob:DT')] }
  assert.deepEqual(encoders(shared), [])
})

test('a relay module is driven by IN and is powered only with VCC and GND wired directly', () => {
  const circuit: Circuit = {
    parts: [{ id: 'k1', kind: 'relay', label: 'Relay Module', x: 0, y: 0, value: '' }],
    nets: [net('i', 'board:D7', 'k1:IN'), net('v', 'board:5V', 'k1:VCC'), net('g', 'board:GND', 'k1:GND')],
  }
  assert.deepEqual(signalDrives(circuit), { k1: { pin: 'D7', powered: true } })
  assert.deepEqual(signalDrives({ ...circuit, nets: circuit.nets.filter(n => n.id !== 'v') }), { k1: { pin: 'D7', powered: false } })
  assert.deepEqual(signalDrives({ ...circuit, nets: circuit.nets.filter(n => n.id !== 'i') }), {})
  assert.equal(relayActiveLow('Active High'), false)
  assert.equal(relayActiveLow(''), false)
  assert.equal(relayActiveLow('active low'), true)
  assert.equal(relayActiveLow('Below'), false)
})

test('the catalogue offers all eight new parts under a Title Case name', () => {
  for (const kind of ['relay', 'joystick', 'encoder', 'gas', 'flame', 'sound', 'soil', 'rain']) {
    const entry = PART_CATALOG.find(p => p.kind === kind)
    assert.ok(entry, `${kind} is missing from the catalogue`)
    assert.match(entry.label, /^([A-Z][a-z0-9]*)( [A-Z][a-z0-9]*)*$/)
  }
})

test('the relay, joystick, encoder and gas module go to Wokwi; the others are refused with a reason', () => {
  const circuit: Circuit = {
    parts: [
      { id: 'k1', kind: 'relay', label: 'Relay Module', x: 0, y: 0, value: 'Active Low' },
      { id: 'js', kind: 'joystick', label: 'Joystick', x: 0, y: 0, value: '' },
      { id: 'knob', kind: 'encoder', label: 'Rotary Encoder', x: 0, y: 0, value: '' },
      { id: 'mq', kind: 'gas', label: 'Gas Sensor', x: 0, y: 0, value: '20 %' },
    ],
    nets: [net('i', 'board:D7', 'k1:IN'), net('h', 'board:A0', 'js:HORZ'), net('c', 'board:D2', 'knob:CLK'), net('a', 'board:A1', 'mq:AO'), net('g', 'board:GND', 'k1:GND', 'js:GND', 'knob:GND', 'mq:GND')],
  }
  const content = { boardId: 'uno', files: [], dependencies: [], circuit } as unknown as ProjectContent
  const diagram = toWokwiDiagram(content)
  const type = (id: string) => diagram.parts.find(p => p.id === id)?.type
  assert.deepEqual(['k1', 'js', 'knob', 'mq'].map(type), ['wokwi-relay-module', 'wokwi-analog-joystick', 'wokwi-ky-040', 'wokwi-gas-sensor'])
  assert.ok(diagram.connections.some(c => c[0] === 'board:A1' && c[1] === 'mq:AOUT'))
  const back = fromWokwiDiagram(diagram, { uno: ['D2', 'D7', 'A0', 'A1', 'GND'], nano: [], mega: [] })
  assert.deepEqual(back.skipped, [])
  assert.deepEqual(diagram.parts.find(p => p.id === 'k1')?.attrs, { transistor: 'pnp' })
  assert.deepEqual(back.circuit.parts.map(p => [p.kind, p.value]), [['relay', 'Active Low'], ['joystick', ''], ['encoder', ''], ['gas', '0 %']])
  for (const kind of ['flame', 'sound', 'soil', 'rain'] as const) {
    const lone = { ...content, circuit: { parts: [{ id: 'x', kind, label: '', x: 0, y: 0, value: '' }], nets: [] } } as unknown as ProjectContent
    assert.throws(() => toWokwiDiagram(lone), /Wokwi has no .*Export the ProjectCraft bundle instead/)
  }
})

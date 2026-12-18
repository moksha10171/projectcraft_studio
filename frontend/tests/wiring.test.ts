import assert from 'node:assert/strict'
import test from 'node:test'
import { disconnect, nearestTerminal, removePart, removeWire, terminalName, wiredTo } from '../features/circuit/wiring'
import { newPart, partSimulation, searchParts } from '../features/circuit/parts'
import { connect } from '../features/circuit/graph'
import type { Circuit } from '../features/project/types'

const positions = { 'board:D2': { x: 290, y: 92 }, 'board:D3': { x: 290, y: 112 }, 'led_1:A': { x: 460, y: 164 } }

test('a dragged wire snaps to the nearest pin in reach, never back to where it started', () => {
  assert.equal(nearestTerminal(positions, { x: 293, y: 95 }, 14), 'board:D2')
  assert.equal(nearestTerminal(positions, { x: 291, y: 104 }, 14), 'board:D3', 'the closer of two neighbours')
  assert.equal(nearestTerminal(positions, { x: 293, y: 95 }, 14, 'board:D2'), null)
  assert.equal(nearestTerminal(positions, { x: 380, y: 130 }, 14), null, 'empty canvas connects nothing')
})

test('wires can be taken apart one end at a time', () => {
  let circuit: Circuit = { parts: [], nets: [] }
  circuit = connect(circuit, 'board:D2', 'led_1:A')
  circuit = connect(circuit, 'board:D2', 'board:D3')
  assert.deepEqual(wiredTo(circuit, 'board:D2').sort(), ['board:D3', 'led_1:A'])
  circuit = disconnect(circuit, 'board:D3')
  assert.deepEqual(wiredTo(circuit, 'board:D2'), ['led_1:A'])
  circuit = disconnect(circuit, 'led_1:A')
  assert.equal(circuit.nets.length, 0, 'a wire with one end left is removed')
})

test('terminal names read as pins and part names', () => {
  assert.equal(terminalName('board:D13', {}), 'D13')
  assert.equal(terminalName('led_1:A', { led_1: 'Status LED' }), 'Status LED · A')
})

test('the part tray searches names, groups and common names', () => {
  assert.deepEqual(searchParts('hc-sr04').map(p => p.kind), ['distance'])
  assert.deepEqual(searchParts('', 'Displays').map(p => p.kind), ['lcd', 'oled'])
  assert.ok(searchParts('screen').every(p => p.category === 'Displays'))
  assert.equal(searchParts('zzz').length, 0)
})

test('a dropped part is centred on the drop point and gets a unique id', () => {
  const a = newPart('led', [], { x: 600, y: 300 }), b = newPart('led', [a])
  assert.deepEqual([a.x, a.y], [550, 268])
  assert.notEqual(a.id, b.id)
  assert.equal(a.label, 'LED')
})

test('the inspector says plainly what each board simulates', () => {
  const uno = { id: 'uno' as const, mode: 'arduino' as const, emulator: 'avr8js' }
  const pi = { id: 'pi4' as const, mode: 'raspberry-pi' as const, emulator: 'pyodide' }
  const mega = { id: 'mega' as const, mode: 'arduino' as const, emulator: null }
  assert.equal(partSimulation('lcd', uno).simulated, true)
  assert.equal(partSimulation('lcd', pi).simulated, false)
  assert.equal(partSimulation('distance', pi).simulated, true)
  assert.equal(partSimulation('led', mega).simulated, false)
})

test('removing a part takes its wire ends with it, and a wire it leaves with one end goes too', () => {
  const circuit: Circuit = {
    parts: [{ id: 'led_1', kind: 'led', label: 'LED', x: 400, y: 100, value: '' }, { id: 'r_1', kind: 'resistor', label: 'Resistor', x: 400, y: 200, value: '220 Ω' }],
    nets: [{ id: 'n1', label: 'Signal', terminals: ['board:D13', 'led_1:A'] }, { id: 'n2', label: 'Ground', terminals: ['led_1:K', 'r_1:1', 'board:GND'] }],
  }
  const after = removePart(circuit, 'led_1')
  assert.deepEqual(after.parts.map(p => p.id), ['r_1'])
  assert.deepEqual(after.nets, [{ id: 'n2', label: 'Ground', terminals: ['r_1:1', 'board:GND'] }])
  assert.deepEqual(removeWire(circuit, 'n1').nets.map(n => n.id), ['n2'])
  assert.equal(removeWire(circuit, 'n1').parts, circuit.parts, 'parts stay as they were')
})

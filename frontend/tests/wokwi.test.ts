import assert from 'node:assert/strict'
import test from 'node:test'
import { fromWokwiDiagram, ohms, ohmsLabel, toWokwiDiagram } from '../features/project/wokwi'
import type { ProjectContent } from '../features/project/types'

const pins = {
  uno: [...Array.from({ length: 14 }, (_, i) => `D${i}`), ...Array.from({ length: 6 }, (_, i) => `A${i}`), '5V', '3V3', 'GND'],
  nano: [...Array.from({ length: 14 }, (_, i) => `D${i}`), ...Array.from({ length: 8 }, (_, i) => `A${i}`), '5V', '3V3', 'GND'],
  mega: [...Array.from({ length: 54 }, (_, i) => `D${i}`), ...Array.from({ length: 16 }, (_, i) => `A${i}`), '5V', '3V3', 'GND'],
}

const blink: ProjectContent = {
  name: 'Blink', boardId: 'uno', coreVersion: '1.8.8', notes: '', dependencies: [{ name: 'Servo', version: '1.3.0', source: 'arduino-library' }],
  files: [{ name: 'sketch.ino', content: 'void setup(){}\nvoid loop(){}\n', type: 'code' }],
  circuit: {
    parts: [
      { id: 'r1', kind: 'resistor', label: 'Resistor', value: '330 Ω', x: 470, y: 230 },
      { id: 'led1', kind: 'led', label: 'LED', value: '', x: 470, y: 350 },
      { id: 'button1', kind: 'button', label: 'Push Button', value: '', x: 470, y: 110 },
    ],
    nets: [
      { id: 'n1', label: 'Signal', terminals: ['board:D13', 'r1:1'] },
      { id: 'n2', label: 'LED', terminals: ['r1:2', 'led1:A'] },
      { id: 'n3', label: 'GND', terminals: ['led1:K', 'board:GND', 'button1:2'] },
      { id: 'n4', label: 'Input', terminals: ['board:D2', 'button1:1'] },
    ],
  },
}

test('resistance text converts both ways', () => {
  assert.equal(ohms('330 Ω'), '330')
  assert.equal(ohms('10 kΩ'), '10000')
  assert.equal(ohms('4.7k'), '4700')
  assert.equal(ohms('1M'), '1000000')
  assert.equal(ohms('SG90'), null)
  assert.equal(ohmsLabel('220'), '220 Ω')
  assert.equal(ohmsLabel('10000'), '10 kΩ')
  assert.equal(ohmsLabel('4700'), '4.7 kΩ')
})

test('export writes Wokwi part types, pin names and a star of wires per net', () => {
  const diagram = toWokwiDiagram(blink)
  assert.equal(diagram.version, 1)
  assert.deepEqual(diagram.parts.map(p => p.type), ['wokwi-arduino-uno', 'wokwi-resistor', 'wokwi-led', 'wokwi-pushbutton'])
  assert.equal(diagram.parts[1].attrs?.value, '330')
  const wires = diagram.connections.map(([a, b]) => `${a}-${b}`)
  assert.ok(wires.includes('board:13-r1:1'))
  assert.ok(wires.includes('r1:2-led1:A'))
  assert.ok(wires.includes('led1:C-board:GND.1'))
  assert.ok(wires.includes('led1:C-button1:2.l'))
  assert.equal(diagram.connections.find(([a]) => a === 'led1:C')?.[2], 'black')
  assert.deepEqual(diagram.dependencies, { Servo: '1.3.0' })
})

test('a Raspberry Pi project is refused, because Wokwi has no Pi 4 board', () => {
  assert.throws(() => toWokwiDiagram({ ...blink, boardId: 'pi4', circuit: { parts: [], nets: [] } }), /Raspberry Pi 4/)
})

test('export then import gives back the same connectivity', () => {
  const imported = fromWokwiDiagram(JSON.parse(JSON.stringify(toWokwiDiagram(blink))), pins)
  assert.equal(imported.boardId, 'uno')
  assert.deepEqual(imported.skipped, [])
  const nets = (c: ProjectContent['circuit']) => c.nets.map(n => [...n.terminals].sort().join(' ')).sort()
  assert.deepEqual(nets(imported.circuit), nets(blink.circuit))
  assert.equal(imported.circuit.parts.find(p => p.id === 'r1')?.value, '330 Ω')
})

test('import maps a diagram written in Wokwi, with any GND, the right-hand button legs and unknown parts reported', () => {
  const diagram = {
    version: 1, author: 'Someone', editor: 'wokwi',
    parts: [
      { type: 'wokwi-arduino-nano', id: 'nano', top: 0, left: 0, attrs: {} },
      { type: 'wokwi-breadboard-mini', id: 'bb1', top: 0, left: 0, attrs: {} },
      { type: 'wokwi-pushbutton', id: 'BTN-1', top: 10, left: 10, attrs: { color: 'green', label: 'Start' } },
      { type: 'wokwi-potentiometer', id: 'pot1', top: 10, left: 10, attrs: {} },
      { type: 'wokwi-lcd1602', id: 'lcd1', top: 10, left: 10, attrs: {} },
    ],
    connections: [
      ['BTN-1:1.r', 'nano:2', 'green', ['v0']],
      ['BTN-1:2.r', 'nano:GND.2', 'black', []],
      ['pot1:SIG', 'nano:A7', 'green', []],
      ['pot1:VCC', 'nano:5V', 'red', []],
      ['pot1:GND', 'nano:GND.1', 'black', []],
      ['lcd1:SDA', 'nano:A4', 'green', []],
      ['nano:3.3V', 'nano:AREF', 'red', []],
    ],
  }
  const imported = fromWokwiDiagram(diagram, pins)
  assert.equal(imported.boardId, 'nano')
  const button = imported.circuit.parts.find(p => p.kind === 'button')!
  assert.equal(button.id, 'btn-1')
  assert.equal(button.label, 'Start')
  const netWith = (t: string) => imported.circuit.nets.find(n => n.terminals.includes(t))?.terminals.sort()
  assert.deepEqual(netWith('btn-1:1'), ['board:D2', 'btn-1:1'])
  assert.deepEqual(netWith('board:GND'), ['board:GND', 'btn-1:2', 'pot1:1'])
  assert.deepEqual(netWith('pot1:W'), ['board:A7', 'pot1:W'])
  assert.deepEqual(imported.skipped, ['lcd1 (wokwi-lcd1602 wired in parallel; only the I2C version is supported)', '2 connections to pins or parts Studio does not model'])
  assert.ok(imported.circuit.nets.every(n => /^net\d+$/.test(n.id)))
})

test('import explains boards it cannot take', () => {
  assert.throws(() => fromWokwiDiagram({ parts: [{ type: 'board-esp32-devkit-c-v4', id: 'esp' }], connections: [] }, pins), /board-esp32-devkit-c-v4/)
  assert.throws(() => fromWokwiDiagram({ parts: [], connections: [] }, pins), /no Arduino/)
  assert.throws(() => fromWokwiDiagram({ hello: 1 }, pins), /not a Wokwi diagram/)
})


test('I2C displays convert with their address, and a parallel LCD is reported as skipped', () => {
  const content: ProjectContent = { ...blink, dependencies: [], circuit: {
    parts: [{ id: 'lcd1', kind: 'lcd', label: 'LCD 16x2', value: '0x3F', x: 460, y: 100 }, { id: 'oled1', kind: 'oled', label: 'OLED 128x64', value: '', x: 610, y: 100 }],
    nets: [{ id: 'sda', label: 'SDA', terminals: ['board:A4', 'lcd1:SDA', 'oled1:SDA'] }, { id: 'gnd', label: 'GND', terminals: ['board:GND', 'lcd1:GND'] }],
  } }
  const diagram = toWokwiDiagram(content)
  assert.deepEqual(diagram.parts.find(p => p.id === 'lcd1'), { type: 'wokwi-lcd1602', id: 'lcd1', top: 0, left: 360, attrs: { pins: 'i2c', i2cAddress: '0x3f' } })
  assert.deepEqual(diagram.parts.find(p => p.id === 'oled1')?.attrs, { i2cAddress: '0x3c' })
  assert.ok(diagram.connections.some(c => c[0] === 'board:A4' && c[1] === 'oled1:SDA'))
  const back = fromWokwiDiagram(diagram, pins)
  assert.deepEqual(back.circuit.parts.map(p => [p.kind, p.value]), [['lcd', '0x3F'], ['oled', '0x3C']])
  assert.deepEqual(back.skipped, [])
  assert.deepEqual(back.circuit.nets.find(n => n.terminals.includes('board:A4'))?.terminals.sort(), ['board:A4', 'lcd1:SDA', 'oled1:SDA'])
  const parallel = fromWokwiDiagram({ ...diagram, parts: [diagram.parts[0], { type: 'wokwi-lcd1602', id: 'lcd1', attrs: {} }] }, pins)
  assert.deepEqual(parallel.circuit.parts, [])
  assert.match(parallel.skipped[0], /wired in parallel/)
})

test('every catalog example with a Wokwi diagram opens in Studio with its whole circuit', async () => {
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const root = join(import.meta.dirname, '..', '..')
  const catalog = JSON.parse(readFileSync(join(root, 'data/projects/projects.json'), 'utf8')) as { slug: string; diagramPath?: string; wiring?: unknown[] }[]
  const withDiagram = catalog.filter(entry => entry.diagramPath)
  assert.equal(withDiagram.length, 6)
  for (const entry of withDiagram) {
    const imported = fromWokwiDiagram(JSON.parse(readFileSync(join(root, entry.diagramPath!), 'utf8')), pins)
    assert.equal(imported.boardId, 'uno', entry.slug)
    assert.deepEqual(imported.skipped, [], `${entry.slug} imports every part and connection`)
    assert.ok(imported.circuit.parts.length > 0 && imported.circuit.nets.length > 0, entry.slug)
  }
})

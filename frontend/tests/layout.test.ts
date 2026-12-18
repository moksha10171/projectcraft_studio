import assert from 'node:assert/strict'
import test from 'node:test'
import { BOARD_LEFT, BOARD_RIGHT, BOARD_TOP, boardBottom, fitView, netRoles, terminalPositions, wirePath, zoomAbout } from '../features/circuit/layout'
import type { Part } from '../features/project/types'

const pins = [...Array.from({ length: 14 }, (_, i) => `D${i}`), ...Array.from({ length: 6 }, (_, i) => `A${i}`), '5V', '3V3', 'GND']
const parts: Part[] = [
  { id: 'pot1', kind: 'potentiometer', label: 'Pot', x: 480, y: 110, value: '' },
  { id: 'servo1', kind: 'servo', label: 'Servo', x: 480, y: 260, value: '' },
]

/** Corner points of an M/H/V path. */
function corners(path: string) {
  const points: { x: number; y: number }[] = []
  for (const [, command, a, b] of path.matchAll(/([MHV])(-?[\d.]+)(?: (-?[\d.]+))?/g)) {
    const last = points.at(-1)!
    points.push(command === 'M' ? { x: Number(a), y: Number(b) } : command === 'H' ? { x: Number(a), y: last.y } : { x: last.x, y: Number(a) })
  }
  return points
}

test('wires from either side of the board reach parts without crossing the board', () => {
  const at = terminalPositions(pins, parts), bottom = boardBottom(pins.length)
  for (let lane = 0; lane < 12; lane++) for (const from of pins.map(p => `board:${p}`)) for (const to of ['pot1:1', 'pot1:W', 'pot1:2', 'servo1:SIG', 'servo1:GND']) {
    const points = corners(wirePath(at[from], at[to], lane))
    assert.deepEqual([points[0], points.at(-1)], [at[from], at[to]])
    for (let i = 1; i < points.length; i++) {
      const [p, q] = [points[i - 1], points[i]]
      const crosses = Math.max(p.x, q.x) > BOARD_LEFT && Math.min(p.x, q.x) < BOARD_RIGHT && Math.max(p.y, q.y) > BOARD_TOP && Math.min(p.y, q.y) < bottom
      assert.ok(!crosses, `${from} → ${to} lane ${lane}: segment ${JSON.stringify([p, q])} crosses the board`)
    }
    assert.ok(points.at(-2)!.y > points.at(-1)!.y, 'parts are entered from below')
  }
})

test('the fitted view contains every part, wire and pin', () => {
  const view = fitView(pins.length, { parts }), at = terminalPositions(pins, parts)
  for (const [name, p] of Object.entries(at)) assert.ok(p.x >= view.x && p.x <= view.x + view.width && p.y >= view.y && p.y <= view.y + view.height, name)
  for (let lane = 0; lane < 12; lane++) for (const p of corners(wirePath(at['board:GND'], at['pot1:1'], lane))) assert.ok(p.x >= view.x && p.y >= view.y, JSON.stringify(p))
  const moved = fitView(pins.length, { parts: [{ ...parts[0], x: 1200, y: 900 }] })
  assert.ok(moved.x + moved.width >= 1300 && moved.y + moved.height >= 964)
  assert.ok(fitView(pins.length, { parts: [] }).width < 460, 'a bare board is not shrunk by empty space')
})

test('supply, ground and signal nets get distinct stable roles', () => {
  assert.deepEqual(netRoles([
    { id: 'a', label: '', terminals: ['board:D9', 'x:1'] }, { id: 'b', label: '', terminals: ['board:5V', 'x:2'] },
    { id: 'c', label: '', terminals: ['x:3', 'board:GND'] }, { id: 'd', label: '', terminals: ['x:4', 'y:1'] },
  ]), { a: 'signal-1', b: 'power', c: 'ground', d: 'signal-2' })
})

test('wires between stacked parts go round the side instead of through a part', () => {
  const stacked: Part[] = [{ id: 'r1', kind: 'resistor', label: 'R', x: 480, y: 230, value: '' }, { id: 'led1', kind: 'led', label: 'L', x: 480, y: 350, value: '' }]
  const at = terminalPositions(pins, stacked)
  for (const [from, to] of [['r1:2', 'led1:A'], ['led1:A', 'r1:2'], ['r1:1', 'led1:K']]) for (let lane = 0; lane < 3; lane++) {
    const points = corners(wirePath(at[from], at[to], lane))
    for (let i = 1; i < points.length; i++) for (const part of stacked) {
      const [p, q] = [points[i - 1], points[i]]
      const crosses = Math.max(p.x, q.x) > part.x && Math.min(p.x, q.x) < part.x + 100 && Math.max(p.y, q.y) > part.y && Math.min(p.y, q.y) < part.y + 64
      assert.ok(!crosses, `${from} → ${to}: ${JSON.stringify([p, q])} crosses ${part.id}`)
    }
  }
})

test('zooming keeps the diagram point under the anchor in place, within 40 to 200 %', () => {
  const shown = (zoom: number, offset: { x: number; y: number }, at: { x: number; y: number }) => ({ x: at.x / zoom - offset.x, y: at.y / zoom - offset.y })
  const anchor = { x: 520, y: 300 }, before = { zoom: 1.15, offset: { x: -30, y: 12 } }
  for (const next of [1.3, 0.85, 2]) {
    const after = zoomAbout(before.zoom, before.offset, anchor, next)
    const a = shown(before.zoom, before.offset, anchor), b = shown(after.zoom, after.offset, anchor)
    assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, `at ${next}`)
  }
  assert.equal(zoomAbout(1, { x: 0, y: 0 }, anchor, 5).zoom, 2)
  assert.equal(zoomAbout(1, { x: 0, y: 0 }, anchor, 0.1).zoom, 0.4)
  assert.equal(zoomAbout(1, { x: 0, y: 0 }, anchor, 1 + 0.15).zoom, 1.15, 'steps land on whole percents')
})

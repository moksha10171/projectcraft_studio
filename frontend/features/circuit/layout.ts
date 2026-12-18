/**
 * Geometry of the logical circuit view: board and terminal positions, wire routes and the fitted view.
 * Wires leave the board sideways and enter parts from below, so they cross neither the board nor pin names.
 */
import type { Circuit, Net, Part } from '../project/types'
import { partPorts } from './graph'

export interface Point { x: number; y: number }
export const BOARD_LEFT = 80, BOARD_RIGHT = 290, BOARD_TOP = 52, PIN_TOP = 92, PIN_PITCH = 20
export const PART_WIDTH = 100, PART_HEIGHT = 64

export function boardBottom(pinCount: number): number {
  return Math.max(340, PIN_TOP + (Math.ceil(pinCount / 2) - 1) * PIN_PITCH + 26)
}

/** The first half of the board's pins sits on the right edge (nearest the parts), the rest on the left. */
export function terminalPositions(pins: string[], parts: Part[]): Record<string, Point> {
  const right = Math.ceil(pins.length / 2), positions: Record<string, Point> = {}
  pins.forEach((pin, i) => { positions[`board:${pin}`] = { x: i < right ? BOARD_RIGHT : BOARD_LEFT, y: PIN_TOP + (i < right ? i : i - right) * PIN_PITCH } })
  for (const part of parts) partPorts[part.kind].forEach((port, i, ports) => { positions[`${part.id}:${port}`] = { x: part.x + i * (PART_WIDTH / Math.max(1, ports.length - 1)), y: part.y + PART_HEIGHT } })
  return positions
}

const onBoard = (p: Point) => p.x === BOARD_LEFT || p.x === BOARD_RIGHT

/** Orthogonal wire from a to b. `lane` separates parallel runs belonging to different nets. */
export function wirePath(a: Point, b: Point, lane: number): string {
  if (!onBoard(a) && onBoard(b)) [a, b] = [b, a]
  const bus = BOARD_RIGHT + 30 + (lane % 8) * 14
  const outer = BOARD_LEFT - 14 - (lane % 5) * 10, over = BOARD_TOP - 12 - (lane % 4) * 8
  if (!onBoard(a)) {
    if (Math.abs(a.y - b.y) > PART_HEIGHT) { // stacked parts: go round their right-hand side
      const side = Math.max(a.x, b.x) + 22 + (lane % 3) * 6
      return `M${a.x} ${a.y} V${a.y + 12} H${side} V${b.y + 12} H${b.x} V${b.y}`
    }
    // parts side by side: run underneath both
    const under = Math.max(a.y, b.y) + 16 + (lane % 3) * 6
    return `M${a.x} ${a.y} V${under} H${b.x} V${b.y}`
  }
  const leave = a.x === BOARD_LEFT ? `M${a.x} ${a.y} H${outer} V${over} H${bus}` : `M${a.x} ${a.y} H${bus}`
  if (onBoard(b)) {
    return b.x === BOARD_LEFT
      ? (a.x === BOARD_LEFT ? `M${a.x} ${a.y} H${outer} V${b.y} H${b.x}` : `${leave} V${over} H${outer} V${b.y} H${b.x}`)
      : `${leave} V${b.y} H${b.x}`
  }
  return `${leave} V${b.y + 16 + (lane % 3) * 6} H${b.x} V${b.y}`
}

export type NetRole = 'power' | 'ground' | 'signal-1' | 'signal-2' | 'signal-3' | 'signal-4'

/** Colour role per net: supply and ground are recognisable; signals take stable colours in order. */
export function netRoles(nets: Net[]): Record<string, NetRole> {
  let signals = 0
  return Object.fromEntries(nets.map(net => {
    const role: NetRole = net.terminals.includes('board:GND') ? 'ground'
      : net.terminals.includes('board:5V') || net.terminals.includes('board:3V3') ? 'power'
        : `signal-${(signals++ % 4) + 1}` as NetRole
    return [net.id, role]
  }))
}

/** A view box that contains the board, every part (with its badge) and the wire lanes. */
export function fitView(pinCount: number, circuit: Pick<Circuit, 'parts'>): { x: number; y: number; width: number; height: number } {
  const left = Math.min(8, ...circuit.parts.map(p => p.x - 24))
  const top = Math.min(0, ...circuit.parts.map(p => p.y - 28))
  const right = Math.max(BOARD_RIGHT + 150, ...circuit.parts.map(p => p.x + PART_WIDTH + 48))
  const bottom = Math.max(boardBottom(pinCount) + 20, ...circuit.parts.map(p => p.y + PART_HEIGHT + 44))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export const MIN_ZOOM = 0.4, MAX_ZOOM = 2

/** The canvas zoom limited to its range and rounded, so steps land on whole percents. */
export const clampZoom = (zoom: number) => +Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)).toFixed(2)

/**
 * Zooms the diagram so the point under the anchor stays put. The content is drawn as scale(zoom) translate(offset),
 * so a view point s shows diagram point s / zoom − offset; keeping that fixed gives the new offset.
 */
export function zoomAbout(zoom: number, offset: Point, anchor: Point, next: number): { zoom: number; offset: Point } {
  const to = clampZoom(next)
  return { zoom: to, offset: { x: offset.x + anchor.x / to - anchor.x / zoom, y: offset.y + anchor.y / to - anchor.y / zoom } }
}

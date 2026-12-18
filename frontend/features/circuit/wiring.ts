/** Hit testing and wire edits for drawing connections by dragging from pin to pin. */
import type { Circuit } from '../project/types'
import type { Point } from './layout'

/** The terminal nearest the point within the radius, leaving out the one the wire started from. */
export function nearestTerminal(positions: Record<string, Point>, at: Point, radius: number, exclude?: string): string | null {
  let best: string | null = null, bestDistance = radius * radius
  for (const [terminal, p] of Object.entries(positions)) {
    if (terminal === exclude) continue
    const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2
    if (d <= bestDistance) { best = terminal; bestDistance = d }
  }
  return best
}

/** Takes one terminal off its wire, dropping the wire when fewer than two ends are left. */
export function disconnect(circuit: Circuit, terminal: string): Circuit {
  return { ...circuit, nets: circuit.nets.map(net => ({ ...net, terminals: net.terminals.filter(t => t !== terminal) })).filter(net => net.terminals.length >= 2) }
}

/** Takes a part off the circuit with every wire end on its pins, dropping wires left with fewer than two ends. */
export function removePart(circuit: Circuit, id: string): Circuit {
  return { parts: circuit.parts.filter(p => p.id !== id), nets: circuit.nets.map(net => ({ ...net, terminals: net.terminals.filter(t => !t.startsWith(id + ':')) })).filter(net => net.terminals.length >= 2) }
}

/** Takes one wire off the circuit. */
export function removeWire(circuit: Circuit, netId: string): Circuit {
  return { ...circuit, nets: circuit.nets.filter(net => net.id !== netId) }
}

/** Every terminal the given one is wired to. */
export function wiredTo(circuit: Circuit, terminal: string): string[] {
  return circuit.nets.find(net => net.terminals.includes(terminal))?.terminals.filter(t => t !== terminal) ?? []
}

/** Readable terminal names: "D13" for a board pin, "LED · A" for a part pin. */
export function terminalName(terminal: string, partLabels: Record<string, string>): string {
  const [owner, pin] = terminal.split(':')
  return owner === 'board' ? pin : `${partLabels[owner] ?? owner} · ${pin}`
}

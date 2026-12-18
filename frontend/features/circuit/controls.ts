/**
 * Input parts worked by hand while the sketch runs, beyond the push button and potentiometer:
 * - joystick: wokwi-analog-joystick, two potentiometers and a push switch. VERT is 0 V at the bottom and the supply at
 *   the top; HORZ is the supply at the left and 0 V at the right, as on Wokwi's part. Pressing the stick joins SEL to
 *   GND, so the sketch reads SEL with INPUT_PULLUP.
 * - encoder: wokwi-ky-040, a rotary encoder with pull-ups on CLK and DT and a push switch on SW. Each click clockwise
 *   takes CLK low, then DT low, then CLK high, then DT high again; anticlockwise does the same with DT first. Pressing
 *   the knob joins SW to GND.
 */
import type { Part } from '../project/types'

/** A joystick's position on each axis, 0 to 100 %, with 50 % at rest. The horizontal one sits under the part's id. */
export const verticalKey = (id: string) => `${id}:vertical`
export interface Stick { horizontal: number; vertical: number }
export function stickOf(part: Pick<Part, 'id'>, controls: Record<string, number> = {}): Stick {
  const clamp = (n: number | undefined) => Number.isFinite(n) ? Math.min(100, Math.max(0, n!)) : 50
  return { horizontal: clamp(controls[part.id]), vertical: clamp(controls[verticalKey(part.id)]) }
}
/** HORZ and VERT in volts for a stick position (0 % horizontal is full left, 0 % vertical is full down). */
export function stickVolts({ horizontal, vertical }: Stick, supply = 5): { HORZ: number; VERT: number } {
  return { HORZ: supply * (1 - horizontal / 100), VERT: supply * vertical / 100 }
}
const side = (share: number, low: string, high: string) => share < 50 ? `${low} ${Math.round((50 - share) * 2)} %` : share > 50 ? `${high} ${Math.round((share - 50) * 2)} %` : ''
export function describeStick({ horizontal, vertical }: Stick): string {
  return [side(horizontal, 'Left', 'Right'), side(vertical, 'Down', 'Up')].filter(Boolean).join(', ') || 'Centred'
}

/** Clicks the encoder has turned since the start: positive clockwise. */
export const encoderSteps = (part: Pick<Part, 'id'>, controls: Record<string, number> = {}) => Math.round(controls[part.id] ?? 0)
export const describeSteps = (steps: number) => `${steps > 0 ? '+' : ''}${steps} ${Math.abs(steps) === 1 ? 'click' : 'clicks'}`
/** The [CLK, DT] levels, in order, that one click in each direction passes through, ending at rest (both high). */
export const CLICK_LEVELS: Record<'clockwise' | 'anticlockwise', [number, number][]> = {
  clockwise: [[0, 1], [0, 0], [1, 0], [1, 1]],
  anticlockwise: [[1, 0], [0, 0], [0, 1], [1, 1]],
}
/** How long each of those levels lasts, in µs: four steps make one click take 4 ms. */
export const CLICK_STEP_US = 1000
/** At most this many clicks are played out at once, so a large jump cannot hold the pins for long. */
export const MAX_CLICKS = 24

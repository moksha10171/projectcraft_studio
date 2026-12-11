/** Small tasks checked against what the program did in the simulator, not against how the code looks. */
import type { ProjectContent, TraceEvent } from '../project/types'
import { channelsOf, measure } from '../execution/signal-analysis'

export interface Outcome { done: boolean; detail: string }
export interface Challenge { id: string; title: string; goal: string; hint: string; board: ProjectContent['boardId']; check: (events: TraceEvent[]) => Outcome }

const MIN_CYCLES = 3

/** A pin that repeats at `hertz` and is high for `duty` percent of each cycle. */
function blinks(pin: string, hertz: number, duty: number) {
  return (events: TraceEvent[]): Outcome => {
    const m = measure(pin, channelsOf(events)[pin] || [])
    if (m.cycles < MIN_CYCLES || m.frequencyHz == null || m.dutyPercent == null)
      return { done: false, detail: `Needs ${MIN_CYCLES} full cycles on ${pin}; this run has ${m.cycles}. Let it run a little longer.` }
    const done = Math.abs(m.frequencyHz - hertz) <= hertz * 0.05 && Math.abs(m.dutyPercent - duty) <= 3
    return { done, detail: `Measured ${Number(m.frequencyHz.toFixed(2))} Hz, on ${Math.round(m.dutyPercent)} % of the time. Target: ${hertz} Hz, ${duty} %.` }
  }
}

export const CHALLENGES: Challenge[] = [
  { id: 'uno-faster', board: 'uno', title: 'Blink Faster', goal: 'Blink the built-in LED (D13) twice per second, on and off for equal times.', hint: 'One cycle is one on time plus one off time, and delay() counts milliseconds.', check: blinks('D13', 2, 50) },
  { id: 'uno-flash', board: 'uno', title: 'Short Flash', goal: 'Flash D13 once per second, lit for only a tenth of each second.', hint: 'The two delays do not have to be equal.', check: blinks('D13', 1, 10) },
  { id: 'uno-count', board: 'uno', title: 'Count Out Loud', goal: 'Print the numbers 1 to 5 on Serial, one per line.', hint: 'A for loop with Serial.println(i).', check: events => {
    const lines = events.map(e => e.serial || '').join('').split(/\r?\n/)
    const done = lines.join('\n').includes('1\n2\n3\n4\n5\n')
    return { done, detail: done ? 'All five numbers arrived in order.' : 'The lines 1, 2, 3, 4, 5 have not appeared in order yet.' }
  } },
  { id: 'pi-faster', board: 'pi4', title: 'Blink From Python', goal: 'Blink an LED on GPIO17 five times per second, on and off for equal times.', hint: 'Five cycles per second means each half lasts 0.1 seconds.', check: blinks('GPIO17', 5, 50) },
]

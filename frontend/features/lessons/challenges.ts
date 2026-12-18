/** Small tasks checked against what the program did in the simulator, not against how the code looks. */
import type { ProjectContent, TraceEvent } from '../project/types'
import { channelsOf, measure } from '../execution/signal-analysis'
import { dhtReplies } from '../circuit/sensors'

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

/** A light sensor's AO on A0 reads above half the supply in the dark, below about 100 lux. */
const DARK_VOLTS = 2.5, SETTLE_US = 600_000

/** D13 follows the light sensor on A0: on while dark, off while bright, judged 0.6 s after each change of light. */
function nightLight(events: TraceEvent[]): Outcome {
  const end = events.reduce((last, e) => Math.max(last, e.timeUs), 0)
  const light = events.filter(e => e.pin === 'A0' && e.volts !== undefined), led = events.filter(e => e.pin === 'D13' && e.value !== undefined)
  const ledAt = (time: number) => led.filter(e => e.timeUs <= time).at(-1)?.value ?? 0
  let lit = false, unlit = false
  for (const [i, change] of light.entries()) {
    const settled = change.timeUs + SETTLE_US
    if (settled > (light[i + 1]?.timeUs ?? end)) continue
    const dark = change.volts! > DARK_VOLTS, on = ledAt(settled) === 1
    if (dark !== on) return { done: false, detail: `${dark ? 'It was dark' : 'It was bright'} (A0 at ${change.volts} V) but D13 was ${on ? 'on' : 'off'} 0.6 s later.` }
    if (dark) lit = true; else unlit = true
  }
  if (!light.length) return { done: false, detail: 'Nothing is driving A0. Wire the light sensor\'s AO to A0, VCC to 5V and GND to GND.' }
  return lit && unlit ? { done: true, detail: 'D13 came on in the dark and went off in the light.' }
    : { done: false, detail: `So far D13 was right ${lit ? 'in the dark' : unlit ? 'in the light' : 'nowhere yet'}. Move the light slider ${lit ? 'up to bright' : 'down to dark'} and hold it there for a second.` }
}

const HUMID_PERCENT = 60, REACT_US = 250_000

/** D13 follows a DHT22 on D2: on while the humidity it sent is above 60 %, off otherwise, judged 0.25 s after each reading. */
function humidityAlarm(events: TraceEvent[]): Outcome {
  const edges = events.filter((e): e is TraceEvent & { value: number } => e.pin === 'D2' && e.value !== undefined)
  const led = events.filter(e => e.pin === 'D13' && e.value !== undefined)
  const ledAt = (time: number) => led.filter(e => e.timeUs <= time).at(-1)?.value ?? 0
  const end = events.reduce((last, e) => Math.max(last, e.timeUs), 0)
  const replies = dhtReplies(edges)
  if (!replies.length) return { done: false, detail: 'No reading came from a DHT22 on D2. Wire its data line (SDA on the part) to D2, VCC to 5V and GND to GND, and read it with the DHT library.' }
  let humid = false, dry = false
  for (const [i, reply] of replies.entries()) {
    const judged = reply.timeUs + REACT_US
    if (judged > (replies[i + 1]?.timeUs ?? end)) continue
    const percent = ((reply.bytes[0] << 8) | reply.bytes[1]) / 10, above = percent > HUMID_PERCENT, on = ledAt(judged) === 1
    if (above !== on) return { done: false, detail: `The DHT22 read ${percent} % but D13 was ${on ? 'on' : 'off'} 0.25 s later.` }
    if (above) humid = true; else dry = true
  }
  return humid && dry ? { done: true, detail: 'D13 came on above 60 % humidity and went off below it.' }
    : { done: false, detail: `So far D13 was right ${humid ? 'above 60 %' : dry ? 'at or below 60 %' : 'nowhere yet'}. Move the humidity slider ${humid ? 'down to 60 % or less' : 'above 60 %'} and wait for the next reading.` }
}

export const CHALLENGES: Challenge[] = [
  { id: 'uno-faster', board: 'uno', title: 'Blink Faster', goal: 'Blink the built-in LED (D13) twice per second, on and off for equal times.', hint: 'One cycle is one on time plus one off time, and delay() counts milliseconds.', check: blinks('D13', 2, 50) },
  { id: 'uno-flash', board: 'uno', title: 'Short Flash', goal: 'Flash D13 once per second, lit for only a tenth of each second.', hint: 'The two delays do not have to be equal.', check: blinks('D13', 1, 10) },
  { id: 'uno-count', board: 'uno', title: 'Count Out Loud', goal: 'Print the numbers 1 to 5 on Serial, one per line.', hint: 'A for loop with Serial.println(i).', check: events => {
    const lines = events.map(e => e.serial || '').join('').split(/\r?\n/)
    const done = lines.join('\n').includes('1\n2\n3\n4\n5\n')
    return { done, detail: done ? 'All five numbers arrived in order.' : 'The lines 1, 2, 3, 4, 5 have not appeared in order yet.' }
  } },
  { id: 'uno-night-light', board: 'uno', title: 'Night Light', goal: 'With a light sensor\'s AO on A0, turn the built-in LED (D13) on while it is dark and off while it is bright. While it runs, move the light slider down to dark and back up.', hint: 'analogRead(A0) rises as it gets darker; about 512 is the line between dark and bright.', check: nightLight },
  { id: 'uno-humidity-alarm', board: 'uno', title: 'Humidity Alarm', goal: 'With a DHT22\'s data line on D2, turn the built-in LED (D13) on while the humidity is above 60 % and off at or below it. While it runs, move the humidity slider above 60 % and back down.', hint: 'dht.readHumidity() gives the percentage. A DHT22 measures at most once every two seconds.', check: humidityAlarm },
  { id: 'pi-faster', board: 'pi4', title: 'Blink From Python', goal: 'Blink an LED on GPIO17 five times per second, on and off for equal times.', hint: 'Five cycles per second means each half lasts 0.1 seconds.', check: blinks('GPIO17', 5, 50) },
]

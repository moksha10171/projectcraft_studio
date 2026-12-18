import assert from 'node:assert/strict'
import test from 'node:test'
import { CHALLENGES } from '../features/lessons/challenges'
import { dhtBytes, dhtWaveform } from '../features/circuit/sensors'
import type { TraceEvent } from '../features/project/types'

const check = (id: string, events: TraceEvent[]) => CHALLENGES.find(c => c.id === id)!.check(events)
const square = (pin: string, onUs: number, offUs: number, cycles: number): TraceEvent[] => {
  const events: TraceEvent[] = [{ timeUs: 0, pin, value: 0 }]
  for (let i = 0, t = 1000; i < cycles; i++, t += onUs + offUs) events.push({ timeUs: t, pin, value: 1 }, { timeUs: t + onUs, pin, value: 0 })
  return events
}

test('blink challenges are judged by measured frequency and duty', () => {
  assert.equal(check('uno-faster', square('D13', 250_000, 250_000, 5)).done, true)
  assert.equal(check('uno-faster', square('D13', 1_000_000, 1_000_000, 5)).done, false)
  assert.equal(check('uno-flash', square('D13', 100_000, 900_000, 5)).done, true)
  assert.equal(check('uno-flash', square('D13', 500_000, 500_000, 5)).done, false)
  assert.equal(check('pi-faster', square('GPIO17', 100_000, 100_000, 5)).done, true)
  assert.match(check('uno-faster', square('D13', 250_000, 250_000, 2)).detail, /Needs 3 full cycles/)
})

test('the counting challenge reads lines in order, in one piece or many', () => {
  const uart = (text: string) => [...text].map((serial, i) => ({ timeUs: i, serial }))
  assert.equal(check('uno-count', uart('1\r\n2\r\n3\r\n4\r\n5\r\n')).done, true)
  assert.equal(check('uno-count', uart('1\n2\n4\n3\n5\n')).done, false)
})

test('the night light is judged by D13 a moment after each change of light on A0', () => {
  const run = (steps: [number, number, number][]): TraceEvent[] => [...steps.flatMap(([timeUs, volts, led]): TraceEvent[] => [{ timeUs, pin: 'A0', volts }, { timeUs: timeUs + 1000, pin: 'D13', value: led }]), { timeUs: steps.at(-1)![0] + 1_000_000, serial: '' }]
  assert.equal(check('uno-night-light', run([[0, 1.2, 0], [1_000_000, 4.2, 1], [2_000_000, 1.2, 0]])).done, true)
  const backwards = check('uno-night-light', run([[0, 1.2, 1], [1_000_000, 4.2, 0]]))
  assert.equal(backwards.done, false)
  assert.match(backwards.detail, /It was bright \(A0 at 1.2 V\) but D13 was on/)
  assert.match(check('uno-night-light', run([[0, 1.2, 0]])).detail, /Move the light slider down to dark/)
  assert.match(check('uno-night-light', [{ timeUs: 0, pin: 'D13', value: 0 }]).detail, /Nothing is driving A0/)
})

test('the humidity alarm reads each DHT22 reply off D2 and checks D13 a moment later', () => {
  const run = (readings: [number, number][]): TraceEvent[] => [{ timeUs: 0, pin: 'D2', value: 1 }, ...readings.flatMap(([percent, led], n): TraceEvent[] => {
    const start = 1_000_000 + n * 2_000_000
    return [...dhtWaveform(dhtBytes('dht22', 24, percent)).map(([atUs, high]) => ({ timeUs: start + atUs, pin: 'D2', value: high ? 1 : 0 })), { timeUs: start + 10_000, pin: 'D13', value: led }]
  }), { timeUs: 1_000_000 + readings.length * 2_000_000, serial: '' }]
  assert.equal(check('uno-humidity-alarm', run([[40, 0], [75.5, 1], [55, 0]])).done, true)
  assert.match(check('uno-humidity-alarm', run([[75.5, 0]])).detail, /read 75.5 % but D13 was off/)
  assert.match(check('uno-humidity-alarm', run([[40, 0]])).detail, /Move the humidity slider above 60 %/)
  assert.match(check('uno-humidity-alarm', [{ timeUs: 0, pin: 'D13', value: 0 }]).detail, /No reading came from a DHT22 on D2/)
  const corrupt = run([[40, 0]]).map(e => e.pin === 'D2' && e.timeUs === 1_000_000 + 30 + 160 + 50 + 27 ? { ...e, timeUs: e.timeUs + 43 } : e)
  assert.match(check('uno-humidity-alarm', corrupt).detail, /No reading came/, 'a reply whose checksum fails is not a reading')
})

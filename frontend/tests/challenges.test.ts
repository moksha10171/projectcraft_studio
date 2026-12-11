import assert from 'node:assert/strict'
import test from 'node:test'
import { CHALLENGES } from '../features/lessons/challenges'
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

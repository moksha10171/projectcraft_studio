import assert from 'node:assert/strict'
import test from 'node:test'
import { uartText } from '../features/execution/uart-text'

const feed = (bytes: number[]) => { const text = uartText(); return bytes.map(text) }

test('ASCII bytes come out one character each', () => {
  assert.deepEqual(feed([...Buffer.from('Hi\n')]), ['H', 'i', '\n'])
})

test('a character sent as several bytes comes out whole with its last byte', () => {
  assert.deepEqual(feed([...Buffer.from('24°C')]), ['2', '4', '', '°', 'C'])
  assert.deepEqual(feed([...Buffer.from('é')]), ['', 'é'])
  assert.deepEqual(feed([...Buffer.from('🌡')]), ['', '', '', '🌡'])
})

test('a byte that is not UTF-8 shows as the replacement character', () => {
  assert.deepEqual(feed([0xb0, 0x41]), ['\uFFFD', 'A'])
})

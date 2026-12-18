import assert from 'node:assert/strict'
import test from 'node:test'
import { filterOptions, groupOptions, moveHighlight, orderByGroup, typeAhead } from '../features/ui/listNav'

const boards = [
  { value: 'uno', label: 'Arduino Uno', group: 'Arduino' },
  { value: 'pi4', label: 'Raspberry Pi 4', group: 'Raspberry Pi' },
  { value: 'nano', label: 'Arduino Nano', group: 'Arduino' },
  { value: 'mega', label: 'Arduino Mega 2560', group: 'Arduino', disabled: true },
]

test('search matches every word, in any order, ignoring case and extra spaces', () => {
  assert.deepEqual(filterOptions(boards, '  nano ').map(o => o.value), ['nano'])
  assert.deepEqual(filterOptions(boards, 'ARDUINO   uno').map(o => o.value), ['uno'])
  assert.deepEqual(filterOptions(boards, 'pi raspberry').map(o => o.value), ['pi4'])
  assert.equal(filterOptions(boards, '').length, 4)
  assert.equal(filterOptions(boards, 'zzz').length, 0)
})

test('grouped options are shown together in first-seen order', () => {
  assert.deepEqual(orderByGroup(boards).map(o => o.value), ['uno', 'nano', 'mega', 'pi4'])
  assert.deepEqual(groupOptions(orderByGroup(boards)).map(g => [g.group, g.items.map(i => i.index)]), [['Arduino', [0, 1, 2]], ['Raspberry Pi', [3]]])
})

test('arrow, Home, End and page keys skip disabled options and stop at the ends', () => {
  const list = orderByGroup(boards) // uno, nano, mega (disabled), pi4
  assert.equal(moveHighlight(list, 0, 'ArrowDown'), 1)
  assert.equal(moveHighlight(list, 1, 'ArrowDown'), 3, 'skips the disabled Mega')
  assert.equal(moveHighlight(list, 3, 'ArrowDown'), 3, 'stays on the last option')
  assert.equal(moveHighlight(list, 0, 'ArrowUp'), 0)
  assert.equal(moveHighlight(list, 1, 'End'), 3)
  assert.equal(moveHighlight(list, 3, 'Home'), 0)
  assert.equal(moveHighlight(list, -1, 'ArrowDown'), 0)
  assert.equal(moveHighlight(list, -1, 'ArrowUp'), 3)
  assert.equal(moveHighlight(list, 0, 'PageDown', 8), 3)
  assert.equal(moveHighlight([], 0, 'ArrowDown'), -1)
})

test('typing jumps to a matching option, and repeating a letter cycles through matches', () => {
  const list = orderByGroup(boards)
  assert.equal(typeAhead(list, 0, 'r'), 3)
  assert.equal(typeAhead(list, 0, 'a'), 1, 'the next Arduino after the current one')
  assert.equal(typeAhead(list, 1, 'aa'), 0, 'wraps round and skips the disabled Mega')
  assert.equal(typeAhead(list, 0, 'arduino n'), 1)
  assert.equal(typeAhead(list, 0, 'x'), 0, 'no match keeps the highlight')
})

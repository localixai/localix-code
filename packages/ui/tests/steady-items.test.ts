/** A chat's rows while its history is fetched again: the last ones seen live, until the new are whole. */
import { expect, test } from 'bun:test'

import { steadyItems } from '../src/session/steady-items.ts'

const a = [{ id: 'a' }, { id: 'b' }] as const
const fresh = [{ id: 'a' }] as const

test('a chat that is live shows its rows', () => {
  expect(steadyItems('live', a, null)).toBe(a)
})

test('a chat opened for the first time shows its history as it comes', () => {
  expect(steadyItems('replaying', fresh, null)).toBe(fresh)
})

test('a chat fetched again after its daemon came back keeps the rows it had until the history is whole', () => {
  expect(steadyItems('opening', a, a)).toBe(a)
  expect(steadyItems('replaying', [], a)).toBe(a)
  expect(steadyItems('replaying', fresh, a)).toBe(a)
})

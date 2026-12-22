/**
 * A phone's top line while a chat is read: it goes as the person reads on down, comes back on a
 * move up and near the top, and stays as it is while the chat itself grows under the scroll.
 */
import { expect, test } from 'bun:test'

import type { LineState } from '../src/workspace/use-line-away.ts'
import { lineAfter, lineAt } from '../src/workspace/use-line-away.ts'

const HEIGHT = 5000
/** The line after the chat stood at each of `tops` in turn, its height the same. */
const through = (from: LineState, ...tops: number[]) =>
  tops.reduce((state, top) => lineAfter(state, { top, height: HEIGHT }), from)
const reading = lineAt({ top: 1000, height: HEIGHT })

test('reading on puts it away, a move back up brings it', () => {
  const gone = through(reading, 1010, 1020, 1030)
  expect(gone.away).toBe(true)
  expect(through(gone, 1015, 1000).away).toBe(false)
})

test('a finger that trembles moves nothing', () => {
  expect(through(reading, 1010, 1004, 1016, 1008).away).toBe(false)
})

test('near the chat’s top it always stands', () => {
  expect(through(reading, 1100, 40).away).toBe(false)
})

test('an answer coming in under the scroll is no move of the person’s', () => {
  expect(lineAfter(reading, { top: 1400, height: HEIGHT + 400 }).away).toBe(false)
  const gone = through(reading, 1100)
  expect(lineAfter(gone, { top: 1500, height: HEIGHT + 400 }).away).toBe(true)
})

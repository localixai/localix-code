/**
 * A drag rested at the right edge steps the phone's drawer away for the chat under it: the strip
 * is a finger and a half wide, and the rest as long as a folder takes to open under a drag.
 */
import { expect, test } from 'bun:test'

import { atAwayEdge, AWAY_MS, AWAY_PX } from '../src/drag/drag-away.ts'

test('the strip is the last 48 pixels of the page', () => {
  expect(AWAY_PX).toBe(48)
  expect(atAwayEdge(390 - 48, 390)).toBe(true)
  expect(atAwayEdge(390 - 49, 390)).toBe(false)
})

test('the rest is the linger of a folder under a drag', () => {
  expect(AWAY_MS).toBe(600)
})

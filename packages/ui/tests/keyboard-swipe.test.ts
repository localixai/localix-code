/**
 * A swipe down over the conversation puts the keyboard away: mostly down, past a tap's wobble.
 */
import { expect, test } from 'bun:test'

import { AWAY_DOWN_PX, putsKeyboardAway } from '../src/lib/keyboard-swipe.ts'

const from = { x: 200, y: 300 }

test('a swipe down past 24 pixels puts the keyboard away', () => {
  expect(putsKeyboardAway(from, { x: 200, y: 300 + AWAY_DOWN_PX })).toBe(true)
  expect(putsKeyboardAway(from, { x: 200, y: 300 + AWAY_DOWN_PX - 1 })).toBe(false)
})

test('a swipe up, a sideways one or a slanted one keeps it', () => {
  expect(putsKeyboardAway(from, { x: 200, y: 200 })).toBe(false)
  expect(putsKeyboardAway(from, { x: 300, y: 310 })).toBe(false)
  expect(putsKeyboardAway(from, { x: 219, y: 339 })).toBe(true)
  expect(putsKeyboardAway(from, { x: 221, y: 340 })).toBe(false)
})

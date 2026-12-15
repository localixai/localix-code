/**
 * A swipe down over the conversation puts the keyboard away: mostly down, past a tap's wobble.
 */
import { expect, test } from 'bun:test'

import {
  AWAY_DOWN_PX,
  KEYBOARD_PX,
  KeyboardWatch,
  putsKeyboardAway,
} from '../src/lib/keyboard-swipe.ts'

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

/** What the keyboard's watch says, in order, of each page size it hears while a field types. */
const heard = (sizes: readonly (readonly [number, number])[], typing = true): boolean[] => {
  const watch = new KeyboardWatch()
  return sizes.map(([width, height]) => watch.seen({ width, height }, typing))
}

test('the page growing back by a keyboard, as the system puts the keyboard away, lets the field go', () => {
  expect(
    heard([
      [400, 800],
      [400, 450],
      [400, 800],
    ]),
  ).toEqual([false, false, true])
})

test('a keyboard that slides away in steps lets the field go once, as it passes its height', () => {
  const rise = [
    [400, 800],
    [400, 450],
    [400, 500],
    [400, 450 + KEYBOARD_PX],
    [400, 800],
  ] as const
  expect(heard(rise)).toEqual([false, false, false, true, false])
})

test('a turn of the phone, a small change or no field typed in keeps everything as it is', () => {
  expect(
    heard([
      [400, 450],
      [800, 400],
      [800, 900],
    ]),
  ).toEqual([false, false, true])
  expect(
    heard([
      [400, 450],
      [900, 450 + KEYBOARD_PX],
    ]),
  ).toEqual([false, false])
  expect(
    heard([
      [400, 800],
      [400, 780],
      [400, 800],
    ]),
  ).toEqual([false, false, false])
  expect(
    heard(
      [
        [400, 450],
        [400, 800],
      ],
      false,
    ),
  ).toEqual([false, false])
})

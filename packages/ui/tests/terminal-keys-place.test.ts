/**
 * A key's place when the phone's keyboard leaves it out (`code` empty, as Gboard sends): read
 * from its name, so the daemon is told Enter, Backspace and the arrows as keys it knows.
 */
import { expect, test } from 'bun:test'

import { placeOf } from '../src/controls/terminal-keys.ts'

test('a key with its place keeps it', () => {
  expect(placeOf('Enter', 'NumpadEnter')).toBe('NumpadEnter')
  expect(placeOf('й', 'KeyQ')).toBe('KeyQ')
})

test("a phone keyboard's key with no place is placed by its name", () => {
  expect(placeOf('Enter', '')).toBe('Enter')
  expect(placeOf('Backspace', '')).toBe('Backspace')
  expect(placeOf('ArrowUp', '')).toBe('ArrowUp')
  expect(placeOf('c', '')).toBe('KeyC')
  expect(placeOf('C', '')).toBe('KeyC')
  expect(placeOf('7', '')).toBe('Digit7')
  expect(placeOf(' ', '')).toBe('Space')
})

test('a key with no place and no name the daemon reads is not sent', () => {
  expect(placeOf('Unidentified', '')).toBeNull()
  expect(placeOf('é', '')).toBeNull()
})

/**
 * The composer's popup keys: the arrows move and wrap, Home and End jump, Enter and Tab accept,
 * Escape closes, and other keys go on to the field.
 */
import { expect, test } from 'bun:test'

import { popupStep } from '../src/composer/popup-keys.ts'

const press = (key: string, shift = false, other = false) => ({ key, shift, other })

test('arrows move and wrap; Home and End jump', () => {
  expect(popupStep(press('ArrowDown'), 2, 3)).toEqual({ type: 'move', active: 0 })
  expect(popupStep(press('ArrowUp'), 0, 3)).toEqual({ type: 'move', active: 2 })
  expect(popupStep(press('End'), 0, 3)).toEqual({ type: 'move', active: 2 })
  expect(popupStep(press('Home'), 2, 3)).toEqual({ type: 'move', active: 0 })
})

test('Enter and Tab accept the active row, clamped to the rows there are', () => {
  expect(popupStep(press('Enter'), 1, 3)).toEqual({ type: 'accept', index: 1 })
  expect(popupStep(press('Tab'), 5, 3)).toEqual({ type: 'accept', index: 2 })
})

test('Escape closes even with no rows; other keys and modified ones go on to the field', () => {
  expect(popupStep(press('Escape'), 0, 0)).toEqual({ type: 'close' })
  expect(popupStep(press('Enter'), 0, 0)).toBeNull()
  expect(popupStep(press('Enter', true), 0, 3)).toBeNull()
  expect(popupStep(press('ArrowDown', false, true), 0, 3)).toBeNull()
  expect(popupStep(press('a'), 0, 3)).toBeNull()
})

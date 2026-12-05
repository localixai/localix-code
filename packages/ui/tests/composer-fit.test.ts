/**
 * The toolbar's folding and the popup's keys: tags go first, then the mode's glyph, then the
 * model drops its effort; the keys move, wrap, accept and close, and leave other keys alone.
 */
import { expect, test } from 'bun:test'

import { popupStep } from '../src/composer/popup-keys.ts'
import { fitRow, foldSteps } from '../src/composer/toolbar-fit.ts'

const picker = { full: 100, compact: 60, icon: 24, hidden: 0 }
const tag = { full: 40, compact: 40, icon: 40, hidden: 0 }
/** Mode, model and two tags: 100 + 100 + 40 + 40 and three gaps of 2 = 286 at full. */
const row = [picker, picker, tag, tag]
const steps = foldSteps({ mode: true, model: true, settings: false, tags: 2 })
const fit = (room: number) => fitRow(row, steps, room, 2)

test('the fold order: tags right to left, the model drops its effort, the mode to its glyph', () => {
  expect(steps).toEqual([
    { index: 3, form: 'hidden' },
    { index: 2, form: 'hidden' },
    { index: 1, form: 'compact' },
    { index: 0, form: 'icon' },
  ])
  expect(foldSteps({ mode: false, model: true, settings: false, tags: 1 })).toEqual([
    { index: 1, form: 'hidden' },
    { index: 0, form: 'compact' },
  ])
  expect(foldSteps({ mode: true, model: false, settings: false, tags: 0 })).toEqual([
    { index: 0, form: 'icon' },
  ])
  expect(foldSteps({ mode: false, model: false, settings: false, tags: 0 })).toEqual([])
})

test('the settings chip follows the model and never folds; the tags after it fold first', () => {
  expect(foldSteps({ mode: true, model: true, settings: true, tags: 2 })).toEqual([
    { index: 4, form: 'hidden' },
    { index: 3, form: 'hidden' },
    { index: 1, form: 'compact' },
    { index: 0, form: 'icon' },
  ])
})

test('the row folds only as far as it must; hidden items take no gap', () => {
  expect(fit(286)).toEqual(['full', 'full', 'full', 'full'])
  expect(fit(285)).toEqual(['full', 'full', 'full', 'hidden'])
  expect(fit(242)).toEqual(['full', 'full', 'hidden', 'hidden'])
  expect(fit(201)).toEqual(['full', 'compact', 'hidden', 'hidden'])
  expect(fit(162)).toEqual(['full', 'compact', 'hidden', 'hidden'])
  expect(fit(161)).toEqual(['icon', 'compact', 'hidden', 'hidden'])
  // Past the last step the model keeps its form (its name is cut by the layout), never a glyph.
  expect(fit(10)).toEqual(['icon', 'compact', 'hidden', 'hidden'])
  expect(fitRow([], [], 0, 2)).toEqual([])
})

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

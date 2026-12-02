//! The composer's foot row folds in one order: tags (rightmost first), the model's reasoning
//! word, then the mode's name; the model's mark and name are never folded away.
import { expect, test } from 'bun:test'
import { fitRow, foldSteps } from './foot-fit'

// Mode 90 wide (24 as its glyph), model 160 (110 without its reasoning), tags 40 and 50.
const mode = { full: 90, icon: 24 }
const model = { full: 160, compact: 110 }
const row = [mode, model, { full: 40 }, { full: 50 }]
const steps = foldSteps({ mode: true, model: true, tags: 2 })
const gap = 2

test('the fold order is the tags right to left, then the reasoning word, then the mode name', () => {
  expect(steps).toEqual([
    { index: 3, form: 'hidden' }, { index: 2, form: 'hidden' },
    { index: 1, form: 'compact' }, { index: 0, form: 'icon' },
  ])
  expect(foldSteps({ mode: false, model: true, tags: 1 })).toEqual([
    { index: 1, form: 'hidden' }, { index: 0, form: 'compact' },
  ])
  expect(foldSteps({ mode: true, model: false, tags: 0 })).toEqual([{ index: 0, form: 'icon' }])
})

test('each width takes only the steps it needs', () => {
  const all = 90 + 160 + 40 + 50 + 3 * gap
  expect(fitRow(row, steps, all, gap)).toEqual(['full', 'full', 'full', 'full'])
  expect(fitRow(row, steps, all - 1, gap)).toEqual(['full', 'full', 'full', 'hidden'])
  expect(fitRow(row, steps, 90 + 160 + 40 + 2 * gap, gap)).toEqual(['full', 'full', 'full', 'hidden'])
  expect(fitRow(row, steps, 90 + 160 + 2 * gap, gap)).toEqual(['full', 'full', 'hidden', 'hidden'])
  expect(fitRow(row, steps, 90 + 110 + gap, gap)).toEqual(['full', 'compact', 'hidden', 'hidden'])
  expect(fitRow(row, steps, 24 + 110 + gap, gap)).toEqual(['icon', 'compact', 'hidden', 'hidden'])
})

test('past the last step the row stays folded and leaves the rest to the model name\'s cut', () => {
  expect(fitRow(row, steps, 60, gap)).toEqual(['icon', 'compact', 'hidden', 'hidden'])
  expect(fitRow(row, steps, 0, gap)).toEqual(['icon', 'compact', 'hidden', 'hidden'])
})

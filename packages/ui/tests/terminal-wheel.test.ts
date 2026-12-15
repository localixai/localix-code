/**
 * The wheel over a terminal, as a mouse and a trackpad turn it: whole rows from pixels, lines or
 * pages, what is left over kept for the next turn so a slow trackpad still moves, a burst held to
 * a few dozen rows, and the cell under the pointer.
 */
import { expect, test } from 'bun:test'

import { wheelCell, wheelPixels, wheelStep } from '../src/terminals/terminal-wheel.ts'

test('a turn in lines or pages is pixels of the screen', () => {
  // A row of a 13px font is 16.9px tall; the screen shows 30 rows.
  expect(wheelPixels(120, 0, 16.9, 30)).toBe(120)
  expect(wheelPixels(3, 1, 16.9, 30)).toBeCloseTo(50.7)
  expect(wheelPixels(1, 2, 16.9, 30)).toBeCloseTo(507)
})

test('pixels add up to whole rows, the rest kept for the next turn', () => {
  const row = 20
  let left = 0
  const turns = [6, 6, 6, 6].map((px) => {
    const step = wheelStep(left, px, row)
    left = step.left
    return step.rows
  })
  // A trackpad's small moves: nothing until a whole row, then one.
  expect(turns).toEqual([0, 0, 0, 1])
  expect(left).toBe(4)
  // Up is toward the history: negative.
  expect(wheelStep(0, -45, row)).toEqual({ rows: -2, left: -5 })
  // A flung wheel moves at most 40 rows at once.
  expect(wheelStep(0, 100_000, row).rows).toBe(40)
})

test('the cell under the pointer, held to the screen', () => {
  // A 13px font: cells 7.8px wide, 16.9px tall.
  expect(wheelCell(40, 50, 13, { cols: 80, rows: 24 })).toEqual({ x: 5, y: 2 })
  expect(wheelCell(-5, 9999, 13, { cols: 80, rows: 24 })).toEqual({ x: 0, y: 23 })
})

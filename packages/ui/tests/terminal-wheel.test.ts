/**
 * The wheel over a terminal, as a mouse and a trackpad turn it: whole rows from pixels, lines or
 * pages, what is left over kept for the next turn so a slow trackpad still moves, a burst held to
 * a few dozen rows, the cell under the pointer, and what it sends: arrows to a full-screen program
 * that does not take the mouse (less, top, man), as a desktop terminal does, else the wheel itself.
 */
import { expect, test } from 'bun:test'

import { wheelCell, wheelKeys, wheelPixels, wheelStep } from '../src/terminals/terminal-wheel.ts'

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
  // Reversing scroll direction drops opposing leftover sub-row remainder immediately.
  expect(wheelStep(14, -10, row)).toEqual({ rows: 0, left: -10 })
})

test('the cell under the pointer, held to the screen', () => {
  // A 13px font: cells 7.8px wide, 16.9px tall.
  expect(wheelCell(40, 50, 13, { cols: 80, rows: 24 })).toEqual({ x: 5, y: 2 })
  expect(wheelCell(-5, 9999, 13, { cols: 80, rows: 24 })).toEqual({ x: 0, y: 23 })
})

/** What keys a turn sends, by their codes (a key's) or their type (the wheel's). */
const codes = (keys: ReturnType<typeof wheelKeys>) =>
  keys.map((key) => (key.type === 'key' ? key.code : key.type))

test('a full-screen program that does not take the mouse is sent arrows; any other, the wheel', () => {
  const at = { x: 3, y: 7 }
  // less or top: arrows, at most ten a turn.
  expect(codes(wheelKeys(-3, at, { alternate: true, mouse: false }))).toEqual([
    'ArrowUp',
    'ArrowUp',
    'ArrowUp',
  ])
  expect(wheelKeys(25, at, { alternate: true, mouse: false })).toHaveLength(10)
  // A program that takes the mouse, and a shell's history: the wheel over its cell.
  expect(wheelKeys(-3, at, { alternate: true, mouse: true })).toEqual([
    { type: 'wheel', by: -3, x: 3, y: 7 },
  ])
  expect(wheelKeys(2, at, { alternate: false, mouse: false })).toEqual([
    { type: 'wheel', by: 2, x: 3, y: 7 },
  ])
})

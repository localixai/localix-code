/** Where a note over a page stands (`web/note-place.ts`, TERM-173). */
import { expect, test } from 'bun:test'

import { notePlace } from '../src/web/note-place.ts'

const room = { width: 800, height: 600 }
const note = { width: 300, height: 90 }
const at = (x: number, y: number, width: number, height: number) =>
  notePlace({ x, y, width, height }, note, room, 8)

test('a note stands under its element, or over it where there is no room under', () => {
  expect(at(100, 200, 120, 40)).toEqual({ x: 100, y: 248 })
  expect(at(100, 540, 120, 40)).toEqual({ x: 100, y: 442 })
})

test('it stays whole in the page, by the edge the element is at or went past', () => {
  expect(at(700, 200, 90, 40).x).toBe(492)
  expect(at(-50, 200, 90, 40).x).toBe(8)
  // Scrolled out above and below.
  expect(at(100, -400, 120, 40).y).toBe(8)
  expect(at(100, 900, 120, 40).y).toBe(502)
})

test('on an element that takes the whole page it is at the page’s foot, inside it', () => {
  expect(at(0, 0, 800, 2000)).toEqual({ x: 8, y: 502 })
})

test('in a room too narrow or too low for it, its start is what is seen', () => {
  expect(
    notePlace({ x: 50, y: 50, width: 10, height: 10 }, note, { width: 200, height: 60 }, 8),
  ).toEqual({ x: 8, y: 8 })
})

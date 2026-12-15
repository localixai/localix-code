/**
 * A tab torn out of its window: let go outside the window with no place taking it, it goes to a new
 * window with its work session and leaves this one; let go inside, or taken by a place, or with no
 * point reported, it stays. What is carried reads back.
 */
import { expect, test } from 'bun:test'

import type { Doc } from '../src/workspace/docs.ts'
import { carryOf, tornOut } from '../src/workspace/tear-out.ts'

const view = { width: 800, height: 600 }
const end = (x: number, y: number, dropped = false, left = true) => ({
  dropped,
  last: { x, y },
  left,
  view,
})

test('let go outside the window, last seen at an edge on its way out: torn out', () => {
  expect(tornOut(end(799, 300))).toBe(true)
  expect(tornOut(end(5, 300))).toBe(true)
  expect(tornOut(end(400, 595))).toBe(true)
})

test('taken by a place of the page, let go inside, or never over it: it stays', () => {
  expect(tornOut(end(799, 300, true))).toBe(false)
  expect(tornOut(end(400, 300))).toBe(false)
  expect(tornOut({ dropped: false, last: null, left: true, view })).toBe(false)
})

test('let go in its own window’s bar, at the top edge but still over the page: it stays', () => {
  expect(tornOut(end(400, 10, false, false))).toBe(false)
  expect(tornOut(end(400, 31, false, false))).toBe(false)
  expect(tornOut(end(400, 10, false, true))).toBe(true)
})

test('what is carried reads back; anything else is none', () => {
  const doc: Doc = { kind: 'file', path: 'src/a.ts' }
  expect(carryOf(JSON.stringify({ doc, session: 's-1' }))).toEqual({ doc, session: 's-1' })
  expect(carryOf(JSON.stringify({ doc: { kind: 'board' }, session: 'new' }))).toEqual({
    doc: { kind: 'board' },
    session: 'new',
  })
  expect(carryOf(JSON.stringify({ doc: { kind: 'nope' }, session: 's' }))).toBeNull()
  expect(carryOf('{not json')).toBeNull()
  expect(carryOf(null)).toBeNull()
})

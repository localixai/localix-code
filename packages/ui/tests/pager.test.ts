/**
 * A row of pages a finger turns: its axis fixed after a few pixels, a sideways move the row's only
 * while it has a page that way, one to one under the finger with a give past the ends, and the
 * page it comes to as the finger lets go (a flick its way, else past half, else back).
 */
import { describe, expect, test } from 'bun:test'

import { FLICK } from '../src/lib/fling.ts'
import {
  AXIS_PX,
  takenAt,
  axisOf,
  offsetAt,
  pageAfter,
  pagerTakes,
  pagesAt,
  pagesDrawn,
} from '../src/lib/pager.ts'

const WIDTH = 390

describe('the axis of a touch', () => {
  test('is not fixed while the finger stays within a wobble', () => {
    expect(axisOf(AXIS_PX - 1, 2)).toBeNull()
  })

  test('is sideways when the move is more across than down, else down', () => {
    expect(axisOf(-20, 10)).toBe('x')
    expect(axisOf(10, 20)).toBe('y')
  })
})

describe('who owns a sideways move', () => {
  test('the row, toward a page it has; never toward one it has not', () => {
    expect(pagerTakes(0, 4, -30)).toBe(true)
    expect(pagerTakes(0, 4, 30)).toBe(false)
    expect(pagerTakes(3, 4, -30)).toBe(false)
    expect(pagerTakes(3, 4, 30)).toBe(true)
  })
})

describe('the row under the finger', () => {
  test('follows the finger one to one between its ends', () => {
    expect(offsetAt(1, 4, -100, WIDTH)).toBe(-WIDTH - 100)
    expect(pagesAt(offsetAt(1, 4, -WIDTH / 2, WIDTH), WIDTH)).toBe(1.5)
  })

  test('gives less and less past its first and last page', () => {
    const past = offsetAt(0, 4, 200, WIDTH)
    expect(past).toBeGreaterThan(0)
    expect(past).toBeLessThan(200)
    expect(offsetAt(3, 4, -200, WIDTH)).toBeGreaterThan(-3 * WIDTH - 200)
  })
})

describe('the page a release comes to', () => {
  const at = { index: 1, count: 4, width: WIDTH }

  test('a flick turns one page its way, however short', () => {
    expect(pageAfter({ ...at, moved: -20, speed: -FLICK })).toBe(2)
    expect(pageAfter({ ...at, moved: 20, speed: FLICK })).toBe(0)
  })

  test('a slow move turns past half a page, else goes back', () => {
    expect(pageAfter({ ...at, moved: -(WIDTH / 2 + 1), speed: 0 })).toBe(2)
    expect(pageAfter({ ...at, moved: -(WIDTH / 2 - 1), speed: 0 })).toBe(1)
  })

  test('never past the ends', () => {
    expect(pageAfter({ ...at, index: 3, moved: -300, speed: -2 })).toBe(3)
    expect(pageAfter({ ...at, index: 0, moved: 300, speed: 2 })).toBe(0)
  })
})

describe('the pages drawn', () => {
  test('at rest only the page shown is drawn', () => {
    expect(pagesDrawn(2, 2, 4)).toEqual({ lo: 2, hi: 2 })
  })
  test('under a finger between two pages, both are drawn', () => {
    expect(pagesDrawn(1.4, 1.4, 4)).toEqual({ lo: 1, hi: 2 })
  })
  test('a glide across the row draws every page it passes, either way', () => {
    expect(pagesDrawn(0, 3, 4)).toEqual({ lo: 0, hi: 3 })
    expect(pagesDrawn(2.6, 1, 4)).toEqual({ lo: 1, hi: 3 })
  })
  test('a rubber band past an end draws no page that is not there', () => {
    expect(pagesDrawn(-0.2, 0, 4)).toEqual({ lo: 0, hi: 0 })
    expect(pagesDrawn(3, 3.1, 4)).toEqual({ lo: 3, hi: 3 })
  })
})

test('the row takes the finger past the axis’ own pixels, however far along it is first heard of', () => {
  expect(takenAt(300, 290)).toBe(300 - AXIS_PX)
  expect(takenAt(300, 100)).toBe(300 - AXIS_PX)
  expect(takenAt(100, 104)).toBe(104)
})

/**
 * The drawer's swipe is decided after a few pixels: mostly sideways and to the right, and not
 * from the strip at the edge the system keeps for Back.
 */
import { describe, expect, test } from 'bun:test'

import { DECIDE, SYSTEM_EDGE, swipeOf } from '../src/swipe.ts'

describe('swipeOf', () => {
  const from = { x: SYSTEM_EDGE + 40, y: 400 }

  test('a wobble shorter than the decision is not decided yet', () => {
    expect(swipeOf(from, { x: from.x + DECIDE - 1, y: 402 })).toBeNull()
  })

  test('mostly sideways to the right is the drawer', () => {
    expect(swipeOf(from, { x: from.x + DECIDE, y: 404 })).toBe('drawer')
  })

  test('from the system edge, to the left or mostly down is the page', () => {
    expect(swipeOf({ x: SYSTEM_EDGE, y: 400 }, { x: 200, y: 400 })).toBe('page')
    expect(swipeOf(from, { x: from.x - 40, y: 400 })).toBe('page')
    expect(swipeOf(from, { x: from.x + 20, y: 440 })).toBe('page')
  })
})

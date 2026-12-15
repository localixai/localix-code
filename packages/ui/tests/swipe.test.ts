/**
 * The drawer's swipe is decided after a few pixels: mostly sideways and to the right, and not
 * from the strip at the edge the system keeps for Back; open, mostly sideways to the left shuts it.
 */
import { describe, expect, test } from 'bun:test'

import { FINGER_EDGE, gestureEdges, setGestureEdges } from '../src/lib/edges.ts'
import { DECIDE, shutOf, swipeOf } from '../src/lib/swipe.ts'

describe('swipeOf', () => {
  const from = { x: FINGER_EDGE + 40, y: 400 }

  test('a wobble shorter than the decision is not decided yet', () => {
    expect(swipeOf(from, { x: from.x + DECIDE - 1, y: 402 })).toBeNull()
  })

  test('mostly sideways to the right is the drawer', () => {
    expect(swipeOf(from, { x: from.x + DECIDE, y: 404 })).toBe('drawer')
  })

  test('from the system edge, to the left or mostly down is the page', () => {
    expect(swipeOf({ x: FINGER_EDGE - 1, y: 400 }, { x: 200, y: 400 })).toBe('page')
    expect(swipeOf(from, { x: from.x - 40, y: 400 })).toBe('page')
    expect(swipeOf(from, { x: from.x + 20, y: 440 })).toBe('page')
  })
})

describe('shutOf', () => {
  const from = { x: 300, y: 400 }

  test('a wobble shorter than the decision is not decided yet', () => {
    expect(shutOf(from, { x: from.x - DECIDE + 1, y: 402 })).toBeNull()
  })

  test('mostly sideways to the left is the drawer', () => {
    expect(shutOf(from, { x: from.x - DECIDE, y: 404 })).toBe('drawer')
  })

  test('to the right or mostly down is the page: a scroll of its lists', () => {
    expect(shutOf(from, { x: from.x + 40, y: 400 })).toBe('page')
    expect(shutOf(from, { x: from.x - 20, y: 440 })).toBe('page')
  })
})

describe("the system's Back strips, as the app's window says them", () => {
  const wide = { left: 48, right: 40 }

  test('a swipe to the right from inside the left strip is the system Back, never the drawer', () => {
    expect(swipeOf({ x: 47, y: 400 }, { x: 200, y: 400 }, wide)).toBe('page')
    expect(swipeOf({ x: 48, y: 400 }, { x: 200, y: 400 }, wide)).toBe('drawer')
  })

  test('with the three buttons there is no strip: the drawer opens from the very edge', () => {
    expect(swipeOf({ x: 0, y: 400 }, { x: 200, y: 400 }, { left: 0, right: 0 })).toBe('drawer')
  })

  test('a swipe to the left from inside the right strip is the system Back, not a shut swipe', () => {
    // On a page 400 wide the right strip starts past 360.
    const edges = { ...wide }
    const width = globalThis.innerWidth
    Object.defineProperty(globalThis, 'innerWidth', { value: 400, configurable: true })
    try {
      expect(shutOf({ x: 380, y: 400 }, { x: 200, y: 400 }, edges)).toBe('page')
      expect(shutOf({ x: 340, y: 400 }, { x: 200, y: 400 }, edges)).toBe('drawer')
    } finally {
      Object.defineProperty(globalThis, 'innerWidth', { value: width, configurable: true })
    }
  })

  test('the host sets the strips; a broken width counts as none', () => {
    const before = gestureEdges()
    setGestureEdges({ left: 30.5, right: Number.NaN })
    expect(gestureEdges()).toEqual({ left: 30.5, right: 0 })
    setGestureEdges(before)
  })
})

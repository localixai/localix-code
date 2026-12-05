/**
 * The drawer opens on a swipe to the right across the chat: long enough, mostly sideways, and
 * not from the strip at the edge the system keeps for Back.
 */
import { describe, expect, test } from 'bun:test'

import { SYSTEM_EDGE, TRAVEL, opensDrawer } from '../src/swipe.ts'

describe('opensDrawer', () => {
  const from = { x: SYSTEM_EDGE + 40, y: 400 }

  test('a long swipe to the right opens', () => {
    expect(opensDrawer(from, { x: from.x + TRAVEL, y: 410 })).toBe(true)
  })

  test('from the system edge, too short, to the left or mostly down is none', () => {
    expect(opensDrawer({ x: SYSTEM_EDGE, y: 400 }, { x: 200, y: 400 })).toBe(false)
    expect(opensDrawer(from, { x: from.x + TRAVEL - 1, y: 400 })).toBe(false)
    expect(opensDrawer(from, { x: from.x - 100, y: 400 })).toBe(false)
    expect(opensDrawer(from, { x: from.x + 80, y: 480 })).toBe(false)
  })
})

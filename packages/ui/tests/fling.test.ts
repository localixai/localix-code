/**
 * A drag's release: its speed read over its last moments, where that speed carries it, the give
 * past an end, and whether a half-open drawer settles open or shut.
 */
import { describe, expect, test } from 'bun:test'

import {
  FLICK,
  glideMs,
  reach,
  RECENT_MS,
  project,
  rubber,
  settlesOpen,
  lifted,
  track,
  velocity,
} from '../src/lib/fling.ts'

describe('velocity', () => {
  test('is read over the last moments: a slow drag ended by a flick is a flick', () => {
    let samples = track([], { at: 0, x: 0 })
    for (let at = 16; at <= 1000; at += 16) samples = track(samples, { at, x: at * 0.05 })
    samples = track(samples, { at: 1016, x: 50 + 40 })
    samples = track(samples, { at: 1032, x: 50 + 80 })
    expect(samples.every((each) => 1032 - each.at <= RECENT_MS)).toBe(true)
    expect(velocity(samples)).toBeGreaterThan(FLICK)
  })

  test('a finger heard of twice, long apart, has the speed of the way between', () => {
    const flick = track([{ at: 0, x: 0 }], { at: 160, x: 200 })
    expect(velocity(flick)).toBeGreaterThan(FLICK)
    const pause = track([{ at: 0, x: 0 }], { at: 900, x: 12 })
    expect(velocity(pause)).toBeLessThan(FLICK)
  })

  test('a lift counts as the last move, and one where the last move was adds nothing', () => {
    const samples = [{ at: 0, x: 0 }]
    expect(velocity(lifted(samples, { at: 120, x: 90 }))).toBeGreaterThan(FLICK)
    expect(lifted(samples, { at: 120, x: 0 })).toEqual(samples)
  })

  test('a finger that stopped before letting go has no speed', () => {
    expect(velocity([{ at: 10, x: 40 }])).toBe(0)
    expect(velocity([])).toBe(0)
  })
})

describe('project', () => {
  test('carries a moving thing further its way, and a still one nowhere', () => {
    expect(project(100, 1)).toBeGreaterThan(100)
    expect(project(100, -1)).toBeLessThan(100)
    expect(project(100, 0)).toBe(100)
  })
})

describe('rubber', () => {
  test('gives less and less, never past a fifth of the size', () => {
    expect(rubber(0, 400)).toBe(0)
    expect(rubber(-10, 400)).toBe(0)
    const small = rubber(20, 400)
    const big = rubber(400, 400)
    expect(small).toBeGreaterThan(0)
    expect(small).toBeLessThan(20)
    expect(big).toBeLessThan(80)
    expect(rubber(4000, 400)).toBeLessThan(80)
    expect(rubber(40, 400) - rubber(20, 400)).toBeGreaterThan(rubber(420, 400) - rubber(400, 400))
  })
})

describe('settlesOpen', () => {
  test('a flick decides by its way, wherever the drawer is', () => {
    expect(settlesOpen(40, FLICK, 400)).toBe(true)
    expect(settlesOpen(360, -FLICK, 400)).toBe(false)
  })

  test('a slow release settles where it was headed, past half or not', () => {
    expect(settlesOpen(260, 0, 400)).toBe(true)
    expect(settlesOpen(140, 0, 400)).toBe(false)
    expect(settlesOpen(170, 0.4, 400)).toBe(true)
  })
})

describe('reach', () => {
  test('follows the finger one to one up to the width, and gives past it', () => {
    expect(reach(120, 400)).toBe(120)
    expect(reach(400, 400)).toBe(400)
    expect(reach(480, 400)).toBeGreaterThan(400)
    expect(reach(480, 400)).toBeLessThan(480)
  })

  test('never goes past its shut place', () => {
    expect(reach(-60, 400)).toBe(0)
  })
})

describe('glideMs', () => {
  test('a quick release glides on quickly, a slow one takes longer, within a blink and a page', () => {
    const quick = glideMs(200, 2, false)
    const slow = glideMs(200, 0.1, false)
    expect(quick).toBeLessThan(slow)
    expect(quick).toBeGreaterThanOrEqual(160)
    expect(slow).toBeLessThanOrEqual(420)
  })

  test('lands at once under reduced motion', () => {
    expect(glideMs(300, 0.2, true)).toBe(0)
  })
})

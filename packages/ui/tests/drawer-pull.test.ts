/**
 * The drawer pulled by a finger, as the finger's path is read: decided after a few pixels to the
 * right, following the finger, and where it rests as the finger lifts, the lift's own point
 * counted (a quick flick's last stretch can come folded into its lift, with no move of its own).
 */
import { beforeAll, describe, expect, test } from 'bun:test'

import type { PullAt } from '../src/lib/drawer-pull.ts'
import {
  dragFrom,
  follow,
  liftOff,
  placesAt,
  restsAfterCancel,
  restsOpen,
  UNDER,
} from '../src/lib/drawer-pull.ts'

const WIDTH = 340
/** A finger down a second into the page, no strip at the edges the system's. */
const DOWN = { at: 1000, edges: { left: 0, right: 0 } }

/** A drawer with nothing in the page: the path alone is read. */
function drawer(): PullAt & { shown: number } {
  const at = {
    open: false,
    shown: 0,
    show: () => {
      at.shown += 1
    },
    settle: () => undefined,
    parts: () => ({ sheet: null, pushed: [] }),
    kept: true,
  }
  return at
}

beforeAll(() => {
  globalThis.requestAnimationFrame ??= () => 0
  globalThis.cancelAnimationFrame ??= () => undefined
})

/** The moves a slow emulated swipe gave the page, its last stretch missing. */
const MOVES = [
  [60, 103],
  [78, 116],
  [100, 129],
  [225, 139],
  [375, 234],
] as const

describe('a pull from the page', () => {
  test('is decided after a few pixels to the right, and the drawer shows once', () => {
    const at = drawer()
    const drag = dragFrom({ x: 76, y: 400 }, 0, WIDTH)
    expect(follow(drag, { x: 80, y: 400 }, 10, at)).toBe(true)
    expect(drag.decided).toBe(false)
    follow(drag, { x: 103, y: 401 }, 60, at)
    follow(drag, { x: 116, y: 401 }, 78, at)
    expect(drag.decided).toBe(true)
    expect(at.shown).toBe(1)
  })

  test('down the page, it is the page’s', () => {
    const drag = dragFrom({ x: 76, y: 400 }, 0, WIDTH)
    expect(follow(drag, { x: 78, y: 440 }, 10, drawer())).toBe(false)
  })

  test('the lift’s own point counts: past half, it rests open', () => {
    const at = drawer()
    const drag = dragFrom({ x: 76, y: 400 }, 0, WIDTH)
    for (const [stamp, x] of MOVES) follow(drag, { x, y: 400 }, stamp, at)
    // Slowed short of half, with no move after: shut.
    follow(drag, { x: 236, y: 400 }, 470, at)
    expect(restsOpen(drag)).toBe(false)
    expect(liftOff(drag, { x: 341, y: 400, at: 508 }, at)).toBe(true)
    expect(restsOpen(drag)).toBe(true)
  })

  test('a flick whose moves never came is decided by its lift, at the speed of its whole way', () => {
    const at = drawer()
    const drag = dragFrom({ x: 114, y: 400 }, 0, WIDTH, DOWN)
    expect(liftOff(drag, { x: 214, y: 404, at: 1120 }, at)).toBe(true)
    expect(at.shown).toBe(1)
    expect(restsOpen(drag)).toBe(true)
  })

  test('a tap, or a finger that went down the page, lifts as nothing of the drawer’s', () => {
    const at = drawer()
    const tap = dragFrom({ x: 114, y: 400 }, 0, WIDTH, DOWN)
    expect(liftOff(tap, { x: 117, y: 402, at: 1080 }, at)).toBe(false)
    const scroll = dragFrom({ x: 114, y: 400 }, 0, WIDTH, DOWN)
    expect(liftOff(scroll, { x: 130, y: 120, at: 1200 }, at)).toBe(false)
    expect(at.shown).toBe(0)
  })

  test('a lift that tells no place leaves the drag as its moves left it', () => {
    const at = drawer()
    const drag = dragFrom({ x: 76, y: 400 }, 0, WIDTH)
    expect(liftOff(drag, null, at)).toBe(false)
    for (const [stamp, x] of MOVES) follow(drag, { x, y: 400 }, stamp, at)
    expect(liftOff(drag, null, at)).toBe(true)
  })
})

describe('a touch the system takes (its Back from an edge cancels it)', () => {
  test('a drawer pulled out past half goes back shut, not open by where the finger was', () => {
    const at = drawer()
    const drag = dragFrom({ x: 76, y: 400 }, 0, WIDTH)
    for (const [stamp, x] of MOVES) follow(drag, { x, y: 401 }, stamp, at)
    follow(drag, { x: 330, y: 401 }, 400, at)
    expect(restsOpen(drag)).toBe(true)
    expect(restsAfterCancel(drag)).toBe(false)
  })

  test('an open drawer pushed most of the way shut stays open', () => {
    const drag = dragFrom({ x: 300, y: 400 }, WIDTH, WIDTH)
    expect(restsAfterCancel(drag)).toBe(true)
  })
})

describe('the drawer under the chat', () => {
  test('shut, the chat is in place and the drawer waits a third to the left, dimmed', () => {
    expect(placesAt(0, WIDTH)).toEqual({
      sheet: `translate3d(${-Math.round(WIDTH * UNDER)}px, 0, 0)`,
      opacity: '0.5',
      pushed: 'translate3d(0px, 0, 0)',
    })
  })

  test('the chat follows the finger one to one; the drawer comes at a third of its pace', () => {
    const half = placesAt(WIDTH / 2, WIDTH)
    expect(half.pushed).toBe(`translate3d(${WIDTH / 2}px, 0, 0)`)
    expect(half.sheet).toBe(`translate3d(${Math.round((-WIDTH / 2) * UNDER)}px, 0, 0)`)
    expect(half.opacity).toBe('0.75')
  })

  test('open, the chat is off the screen and the drawer in place and clear', () => {
    expect(placesAt(WIDTH, WIDTH)).toEqual({
      sheet: 'translate3d(0px, 0, 0)',
      opacity: '1',
      pushed: `translate3d(${WIDTH}px, 0, 0)`,
    })
  })
})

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
  liftedAt,
  placesAt,
  restsAfterCancel,
  restsOpen,
  UNDER,
} from '../src/lib/drawer-pull.ts'

const WIDTH = 340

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
    // Short of half with no move after: shut.
    expect(restsOpen(drag)).toBe(false)
    const lift = liftedAt([{ clientX: 341, clientY: 400 }])
    if (lift === null) throw new Error('no lift')
    follow(drag, lift, 508, at)
    expect(restsOpen(drag)).toBe(true)
  })

  test('a lift with no point reads as none', () => {
    expect(liftedAt([])).toBeNull()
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

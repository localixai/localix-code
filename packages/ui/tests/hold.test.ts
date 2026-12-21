/**
 * A long press on a row, as a person makes it: held still, a row that drags waits for the lift
 * (its actions) or a move (a drag); one that does not opens its actions at once; a finger that
 * moves before the hold scrolls and lets the press go.
 */
import { describe, expect, test } from 'bun:test'

import {
  cancelled,
  held,
  HOLD_DRIFT,
  HOLD_MS,
  keepsFinger,
  lifted,
  moved,
  pressAt,
} from '../src/lib/hold.ts'

const at = { x: 100, y: 300 }
const near = { x: at.x + HOLD_DRIFT - 1, y: at.y }
const away = { x: at.x, y: at.y + HOLD_DRIFT + 1 }

test('the hold comes a little past the system’s own long press, at 500 ms', () => {
  expect(HOLD_MS).toBe(500)
})

describe('before the hold', () => {
  test('a wobble shorter than the drift keeps the press waiting', () => {
    const step = moved(pressAt(at), near)
    expect(step.act).toBe('none')
    expect(step.press.phase).toBe('waiting')
  })

  test('a move past the drift is a scroll: the press is let go', () => {
    expect(moved(pressAt(at), away).act).toBe('cancel')
  })

  test('a lift before the hold is a tap, not the row’s actions', () => {
    expect(lifted(pressAt(at)).act).toBe('cancel')
  })

  test('the page leaves the finger to scroll until the hold', () => {
    expect(keepsFinger(pressAt(at))).toBe(false)
  })
})

const hold = () => held(pressAt(at), true)

describe('a row that drags', () => {
  test('held, it lifts, is felt and its actions open, the finger still down', () => {
    expect(hold().act).toBe('hold')
    expect(keepsFinger(hold().press)).toBe(true)
  })

  test('lifted where it was held, nothing more opens: the lift is only swallowed', () => {
    expect(lifted(hold().press).act).toBe('lift')
  })

  test('moved on past the drift, its actions shut and it drags; the lift drops it', () => {
    const drag = moved(hold().press, away)
    expect(drag.act).toBe('drag')
    expect(keepsFinger(drag.press)).toBe(true)
    expect(moved(drag.press, { x: 0, y: 0 }).act).toBe('none')
    expect(lifted(drag.press).act).toBe('drop')
  })

  test('a held finger may wobble without starting a drag', () => {
    expect(moved(hold().press, near).act).toBe('none')
  })

  test('taken by the system, a hold or a drag is cancelled', () => {
    expect(cancelled(hold().press).act).toBe('cancel')
    expect(cancelled(moved(hold().press, away).press).act).toBe('cancel')
  })
})

test('a row that does not drag opens its actions the moment it is held', () => {
  const step = held(pressAt(at), false)
  expect(step.act).toBe('actions')
  expect(lifted(step.press).act).toBe('none')
})

test('a hold that comes after the press was let go does nothing', () => {
  const gone = moved(pressAt(at), away).press
  expect(held(gone, true).act).toBe('none')
  expect(cancelled(gone).act).toBe('none')
})

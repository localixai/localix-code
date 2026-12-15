/**
 * A sheet from the bottom under a finger: its stops (open at the lowest, up to the whole screen,
 * down back, then shut), the point where letting go shuts it, the flick that shuts it whatever
 * the place, and who owns a drag: the sheet, or the list under the finger.
 */
import { describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'

import { FLICK } from '../src/lib/fling.ts'
import {
  CLOSE_SHARE,
  flicksShut,
  fullAfter,
  RISE_PX,
  risesPast,
  risingHeight,
  shutsAt,
  stopHeight,
} from '../src/lib/sheet-moves.ts'
import { sheetTakesDrag } from '../src/lib/sheet-owner.ts'

describe('stops', () => {
  test('a half sheet stands at its share of the screen, a whole one at all of it', () => {
    expect(stopHeight(0.55, false)).toBe('55dvh')
    expect(stopHeight(0.55, true)).toBe('100dvh')
  })

  test('a swipe up past the rise makes it whole; a short one leaves it', () => {
    expect(fullAfter(false, -(RISE_PX + 1))).toBe(true)
    expect(fullAfter(false, -RISE_PX)).toBe(false)
    expect(fullAfter(false, 200)).toBe(false)
  })

  test('a swipe down from the whole screen brings it back to the lowest', () => {
    expect(fullAfter(true, RISE_PX + 1)).toBe(false)
    expect(fullAfter(true, 10)).toBe(true)
    expect(fullAfter(true, -300)).toBe(true)
  })

  test('a rising sheet follows the finger up, never down, to the top at most', () => {
    expect(risingHeight(0.55, 120)).toBe('min(100dvh, calc(55dvh + 120px))')
    expect(risingHeight(0.55, -40)).toBe('min(100dvh, calc(55dvh + 0px))')
    expect(risesPast(RISE_PX + 1)).toBe(true)
    expect(risesPast(RISE_PX)).toBe(false)
  })
})

describe('release', () => {
  test('letting go shuts it from a fifth of the way on', () => {
    expect(CLOSE_SHARE).toBe(0.2)
    expect(shutsAt(0.19)).toBe(false)
    expect(shutsAt(0.2)).toBe(true)
  })

  test('a flick down at the end of a slow drag shuts it', () => {
    const samples = [
      { at: 0, x: 100 },
      { at: 50, x: 100 + 50 * FLICK },
    ]
    expect(flicksShut(samples, 1)).toBe(true)
  })

  test('a drag turned back up before letting go is no flick', () => {
    const samples = [
      { at: 0, x: 300 },
      { at: 50, x: 260 },
    ]
    expect(flicksShut(samples, 1)).toBe(false)
    expect(flicksShut([{ at: 0, x: 5 }], 1)).toBe(false)
  })
})

/** A sheet with a list, a row in it, and a field that keeps its drags. */
const page = () => {
  const window = new Window()
  const document = window.document
  document.body.innerHTML =
    '<div id="sheet" data-can-rise=""><div id="list"><p id="row">a</p></div><input id="field" data-vaul-no-drag=""></div>'
  const get = (id: string) => document.getElementById(id) as unknown as Element
  return { sheet: get('sheet'), list: get('list'), row: get('row'), field: get('field') }
}

describe('who owns a drag', () => {
  test('a drag down from a list at its top is the sheet’s', () => {
    const { sheet, row } = page()
    expect(sheetTakesDrag({ target: row, sheet, dx: 1, dy: 20 })).toBe(true)
  })

  test('a drag down in a list scrolled away from its top scrolls the list', () => {
    const { sheet, list, row } = page()
    Object.defineProperty(list, 'scrollTop', { value: 80 })
    expect(sheetTakesDrag({ target: row, sheet, dx: 0, dy: 20 })).toBe(false)
  })

  test('a drag up raises a sheet that can rise, else it is the list’s', () => {
    const { sheet, row } = page()
    expect(sheetTakesDrag({ target: row, sheet, dx: 0, dy: -20 })).toBe(true)
    sheet.removeAttribute('data-can-rise')
    expect(sheetTakesDrag({ target: row, sheet, dx: 0, dy: -20 })).toBe(false)
  })

  test('a sideways drag and a part that keeps its drags are never the sheet’s', () => {
    const { sheet, row, field } = page()
    expect(sheetTakesDrag({ target: row, sheet, dx: 30, dy: 10 })).toBe(false)
    expect(sheetTakesDrag({ target: field, sheet, dx: 0, dy: 30 })).toBe(false)
  })
})

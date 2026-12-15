/**
 * A page at a size of its own, in its slot (TERM-136): drawn at that size when the slot holds it,
 * scaled down by the lesser of the two scales when not, never up, so its frame keeps the size's
 * proportions and the native page fills it exactly, as the Mac's shell fits it.
 */
import { describe, expect, test } from 'bun:test'

import { fittedSize } from '../src/web/page-fit.ts'

const PHONE = { width: 393, height: 852 }

describe('a sized page in its slot', () => {
  test('is drawn at its size where the slot holds it', () => {
    expect(fittedSize({ width: 1200, height: 900 }, PHONE)).toEqual(PHONE)
  })

  test('is scaled down by the height when the slot is short, keeping its proportions', () => {
    const fit = fittedSize({ width: 540, height: 699 }, PHONE)
    expect(fit.height).toBe(699)
    expect(fit.width / fit.height).toBeCloseTo(393 / 852, 5)
  })

  test('is scaled down by the width when the slot is narrow', () => {
    const fit = fittedSize({ width: 300, height: 900 }, PHONE)
    expect(fit.width).toBe(300)
    expect(fit.width / fit.height).toBeCloseTo(393 / 852, 5)
  })

  test('is nothing in a slot with no room', () => {
    expect(fittedSize({ width: 0, height: 500 }, PHONE)).toEqual({ width: 0, height: 0 })
  })
})

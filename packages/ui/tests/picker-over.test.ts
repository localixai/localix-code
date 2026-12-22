/**
 * The model picker risen over the composer stays inside its chat pane: it never climbs over the
 * pane's tab row or the window's title bar, whatever the window's height (a short Mac window cut
 * the tabs and the crumbs).
 */
import { expect, test } from 'bun:test'

import { placeOver } from '../src/composer/model/picker-frame.tsx'

const chip = { left: 446, top: 760 }
const composer = { left: 406, top: 716, width: 768 }

test('a tall pane gives the picker its full height, its foot over the composer', () => {
  const place = placeOver(chip, composer, 70)
  expect(place).toEqual({ left: -40, width: 768, height: 520, above: 50 })
})

test('a short pane keeps the picker under its own top edge', () => {
  // The window 640 high: the pane starts at 70 under its tabs, the composer at 556.
  const place = placeOver({ left: 446, top: 600 }, { ...composer, top: 556 }, 70)
  // Its top, measured from the viewport, is never above the pane's.
  const top = 600 - (place.above ?? 0) - place.height
  expect(top).toBeGreaterThanOrEqual(70)
  expect(place.height).toBeLessThan(520)
})

test('a pane too short for a list still leaves the picker a usable height', () => {
  const place = placeOver({ left: 446, top: 300 }, { ...composer, top: 256 }, 70)
  expect(place.height).toBe(240)
})

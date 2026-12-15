/**
 * How a view glides as a layout moves it (docs/ui.md "Motion"): from where it was drawn to where
 * it goes, by its place alone; one that comes into sight opens from the edge of the row it lies
 * on, fading in, or fades in where it is inside; under Reduce Motion nothing travels, a view that
 * comes only fades in; a view that stays is left alone.
 */
import { expect, test } from 'bun:test'

import { glideOf } from '../src/motion/glide.ts'

const at = (x: number, w = 300) => ({ x, y: 0, w, h: 600 })

test('a view a layout moved starts from where it was drawn', () => {
  // The side shut: the centre goes from 260 to the row's left.
  expect(glideOf(at(260), at(0, 900), 900, false)).toEqual({ x: 260, y: 0, fade: false })
  // A split's second pane: the first one stays, its size its own at once.
  expect(glideOf(at(0, 900), at(0, 450), 900, false)).toBeNull()
})

test('a view that comes opens from its row’s edge, or fades in where it is inside', () => {
  expect(glideOf(null, at(0, 260), 1200, false)).toEqual({ x: -260, y: 0, fade: true })
  expect(glideOf(null, at(800, 400), 1200, false)).toEqual({ x: 400, y: 0, fade: true })
  expect(glideOf(null, at(300, 400), 1200, false)).toEqual({ x: 0, y: 0, fade: true })
})

test('under Reduce Motion nothing travels: a view that comes fades in, the rest stand', () => {
  expect(glideOf(at(260), at(0), 900, true)).toBeNull()
  expect(glideOf(null, at(0, 260), 900, true)).toEqual({ x: 0, y: 0, fade: true })
})

/** A picture shown large, under a hand: what it fits, how it is carried, zoomed and let go. */
import { expect, test } from 'bun:test'

import {
  carried,
  closerScale,
  fitted,
  freedom,
  homeOf,
  LEAVE_PX,
  leaves,
  mostScale,
  pinched,
  step,
  zoomed,
} from '../src/lib/picture-moves.ts'

const room = { width: 400, height: 800 }
const still = { x: 0, y: 0 }

test('a picture is fitted whole, and a small one keeps its size', () => {
  expect(fitted({ width: 2000, height: 1000 }, room)).toEqual({ width: 400, height: 200 })
  expect(fitted({ width: 40, height: 20 }, room)).toEqual({ width: 40, height: 20 })
})

test('let go far enough out it shuts, whichever way it went', () => {
  for (let turn = 0; turn < 360; turn += 15) {
    const way = { x: Math.cos((turn * Math.PI) / 180), y: Math.sin((turn * Math.PI) / 180) }
    const by = (far: number) => ({ x: way.x * far, y: way.y * far })
    expect(leaves(by(LEAVE_PX + 1), still)).toBe(true)
    expect(leaves(by(LEAVE_PX / 2), still)).toBe(false)
    // A flick out shuts it from nearby, one back keeps it from afar.
    expect(leaves(by(20), by(1))).toBe(true)
    expect(leaves(by(200), by(-1))).toBe(false)
  }
})

test('carried further it is smaller and its ground fainter', () => {
  expect(carried(0, room)).toEqual({ scale: 1, veil: 1 })
  const near = carried(60, room)
  const far = carried(200, room)
  expect(far.scale).toBeLessThan(near.scale)
  expect(far.veil).toBeLessThan(near.veil)
})

test('the point between the fingers stays under them', () => {
  const held = { x: 10, y: -20, scale: 1.5 }
  const around = { x: 80, y: 60 }
  const after = zoomed(held, around, 2)
  const point = (of: typeof held) => ({
    x: (around.x - of.x) / of.scale,
    y: (around.y - of.y) / of.scale,
  })
  expect(point(after).x).toBeCloseTo(point(held).x)
  expect(point(after).y).toBeCloseTo(point(held).y)
})

test('past its edge a picture gives less and less, and comes back whole', () => {
  const shown = { width: 400, height: 200 }
  expect(freedom(2, shown, room)).toEqual({ x: 200, y: 0 })
  expect(step(100, 50, 200, 400)).toBe(150)
  const once = step(200, 20, 200, 400) - 200
  expect(once).toBeLessThan(20)
  expect(step(260, 20, 200, 400) - 260).toBeLessThan(once)
  expect(step(260, -20, 200, 400)).toBe(240)
})

test('a double tap fills the room; a pinch is stiff past the closest', () => {
  const natural = { width: 2000, height: 1000 }
  const shown = fitted(natural, room)
  const most = mostScale(natural, shown)
  expect(most).toBe(10)
  expect(closerScale(shown, room, most)).toBe(4)
  expect(pinched(2, 1.2, most)).toBe(1.2)
  expect(pinched(most, 1.2, most)).toBeCloseTo(1.05)
})

test('it goes home over its small one, cut as that is, and nowhere when that is out of sight', () => {
  const shown = { width: 400, height: 200 }
  const home = homeOf({ x: 20, y: 700, width: 50, height: 50 }, shown, room)
  expect(home).toEqual({ x: -155, y: 325, scale: 0.25, cut: { x: 0.25, y: 0 } })
  expect(homeOf({ x: 20, y: -80, width: 50, height: 50 }, shown, room)).toBeNull()
})

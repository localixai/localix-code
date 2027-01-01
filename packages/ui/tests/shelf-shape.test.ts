/** The shelf's outline and where things stand on it: it grows out of the edge with no step, and every mark is on the body at each moment of a spring. */
import { expect, test } from 'bun:test'

import { bodyAt, markAt, roomOf } from '../src/shelf/shelf-room.ts'
import { bodyPath, cardMiddle, placed } from '../src/shelf/shelf-shape.ts'

const COUNT = 5
const ROOM = roomOf('right', COUNT)
const numbers = (path: string) => path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? []

test('the outline begins and ends on the edge, and is never deeper than its body, whatever a spring makes of it', () => {
  for (const open of [-0.05, 0, 0.1, 0.5, 1, 1.08]) {
    const body = bodyAt(open, COUNT, ROOM.long)
    const all = numbers(bodyPath(body))
    expect(all.every(Number.isFinite)).toBe(true)
    expect([all[0], all.at(-2)]).toEqual([0, 0])
    expect(Math.max(...all.filter((_, at) => at % 2 === 0))).toBeCloseTo(body.depth, 1)
  }
})

test('between two moments close to one another no point of it jumps', () => {
  let was = numbers(bodyPath(bodyAt(0, COUNT, ROOM.long)))
  for (let open = 0.01; open <= 1; open += 0.01) {
    const now = numbers(bodyPath(bodyAt(open, COUNT, ROOM.long)))
    expect(Math.max(...now.map((value, at) => Math.abs(value - (was[at] ?? value))))).toBeLessThan(
      3,
    )
    was = now
  }
})

test('at rest the sessions stand in the middle of the sliver, and all of them on the shelf once it is open', () => {
  const sessions = [0, 1, 2, 3].map((at) => markAt(0, at, COUNT, ROOM.long).along)
  expect((sessions[0] ?? 0) + (sessions[3] ?? 0)).toBeCloseTo(ROOM.long, 5)
  const { middle, length, depth } = bodyAt(1, COUNT, ROOM.long)
  for (let at = 0; at < COUNT; at += 1) {
    const { along, across } = markAt(1, at, COUNT, ROOM.long)
    expect(Math.abs(along - middle)).toBeLessThan(length / 2 - 50)
    expect(across + 19).toBeLessThan(depth)
  }
})

test('the card stays in its room and its tip off its corners', () => {
  expect(cardMiddle(200, 84, 400)).toBe(200)
  expect(cardMiddle(50, 84, 400)).toBe(50)
  expect(cardMiddle(30, 300, 400)).toBe(143)
})

test('inward is inward from every edge', () => {
  expect(placed.right(10, 5, 100)).toEqual({ x: 90, y: 5 })
  expect(placed.left(10, 5, 100)).toEqual({ x: 10, y: 5 })
  expect(placed.top(10, 5, 100)).toEqual({ x: 5, y: 10 })
  expect(placed.bottom(10, 5, 100)).toEqual({ x: 5, y: 90 })
})

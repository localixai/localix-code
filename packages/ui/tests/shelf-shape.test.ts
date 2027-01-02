/** The shelf's outline and where things stand on it: it grows out of the edge with no step, and every mark is on the body at each moment of a spring. */
import { expect, test } from 'bun:test'

import { bodyAt, cardOf, FROM, markAt, partsOf, roomOf, sizeOf } from '../src/shelf/shelf-room.ts'
import { bodyPath, cardMiddle, chatMiddle, placed } from '../src/shelf/shelf-shape.ts'

const COUNT = 5
const ROOM = roomOf('right')
const FULL = { count: COUNT, specks: COUNT - 1, middle: ROOM.long / 2 }
const numbers = (path: string) => path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? []

test('the outline begins and ends on the edge, and is never deeper than its body, whatever a spring makes of it', () => {
  for (const open of [-0.05, 0, 0.1, 0.5, 1, 1.08]) {
    const body = bodyAt(open, FULL)
    const all = numbers(bodyPath(body))
    expect(all.every(Number.isFinite)).toBe(true)
    expect([all[0], all.at(-2)]).toEqual([0, 0])
    expect(Math.max(...all.filter((_, at) => at % 2 === 0))).toBeCloseTo(body.depth, 1)
  }
})

test('between two moments close to one another no point of it jumps', () => {
  let was = numbers(bodyPath(bodyAt(0, FULL)))
  for (let open = 0.01; open <= 1; open += 0.01) {
    const now = numbers(bodyPath(bodyAt(open, FULL)))
    expect(Math.max(...now.map((value, at) => Math.abs(value - (was[at] ?? value))))).toBeLessThan(
      3,
    )
    was = now
  }
})

test('at rest the sessions stand in the middle of the sliver, and all of them on the shelf once it is open', () => {
  const sessions = [0, 1, 2, 3].map((at) => markAt(0, at, FULL).along)
  expect((sessions[0] ?? 0) + (sessions[3] ?? 0)).toBeCloseTo(ROOM.long, 5)
  const { middle, length, depth } = bodyAt(1, FULL)
  for (let at = 0; at < COUNT; at += 1) {
    const { along, across } = markAt(1, at, FULL)
    expect(Math.abs(along - middle)).toBeLessThan(length / 2 - 50)
    expect(across + 19).toBeLessThan(depth)
  }
})

test('the card stays in its room and its tip off its corners', () => {
  expect(cardMiddle(200, 84, 400)).toBe(200)
  expect(cardMiddle(50, 84, 400)).toBe(50)
  expect(cardMiddle(30, 300, 400)).toBe(143)
})

/** The foot of a chat so long, whose mark is at 400. */
const at = (long: number, foot: number | null) =>
  chatMiddle(400, { long, room: 800, foot }) + long / 2

test('a chat keeps its foot as it grows, and its mark is beside it all the same', () => {
  const foot = at(300, null)
  expect(foot).toBe(550)
  expect(at(400, foot)).toBe(foot)
  // One line is left of it: that is by its mark, and not where the field was.
  expect(at(56, foot)).toBeLessThan(440)
  // It is never past the room.
  expect(at(760, foot)).toBe(780 - 8)
  expect(chatMiddle(790, { long: 200, room: 800, foot: null })).toBe(688)
})

test('inward is inward from every edge', () => {
  expect(placed.right(10, 5, 100)).toEqual({ x: 90, y: 5 })
  expect(placed.left(10, 5, 100)).toEqual({ x: 10, y: 5 })
  expect(placed.top(10, 5, 100)).toEqual({ x: 5, y: 10 })
  expect(placed.bottom(10, 5, 100)).toEqual({ x: 5, y: 90 })
})

test('only what is drawn takes the pointer: the body at the edge, and the card that stands by it', () => {
  for (const edge of ['right', 'left', 'top', 'bottom'] as const) {
    const room = sizeOf(edge, roomOf(edge))
    const place = roomOf(edge)
    const full = { ...FULL, middle: place.long / 2 }
    const [rest, none] = partsOf(edge, { stage: 'rest', pane: null, live: false }, full, place)
    expect(none).toBeUndefined()
    // No deeper than the sliver is, and at the edge itself.
    const { x = 0, y = 0, width = 0, height = 0 } = rest ?? {}
    expect(Math.min(width, height)).toBe(7)
    const ends = { right: x + width === room.width, left: x === 0, top: y === 0 }
    expect({ ...ends, bottom: y + height === room.height }[edge]).toBe(true)
    const open = partsOf(
      edge,
      {
        stage: 'card',
        pane: { ...cardOf(edge), from: FROM.open, middle: place.long / 2 },
        live: false,
      },
      full,
      place,
    )
    expect(open).toHaveLength(3)
    for (const part of open) {
      expect(Math.min(part.x, part.y)).toBeGreaterThanOrEqual(0)
      expect(part.x + part.width).toBeLessThanOrEqual(room.width)
      expect(part.y + part.height).toBeLessThanOrEqual(room.height)
    }
  }
})

test('at a notch it goes on from that: nothing is drawn where the notch is, and none of its outline is seen', () => {
  const notch = { deep: 32, long: 185 }
  const there = { ...FULL, middle: 600, notch }
  const rest = bodyAt(0, there, { edge: 'top' })
  expect(rest.depth).toBe(32 + bodyAt(0, { ...there, notch: null }, { edge: 'top' }).depth)
  expect(rest.length).toBeGreaterThan(185 + 2 * 20)
  // A speck stands in what is seen under the notch, and a mark under that as it does under an edge.
  expect(markAt(0, 0, there).across).toBeGreaterThan(32)
  expect(markAt(1, 0, there).across - markAt(1, 0, { ...there, notch: null }).across).toBe(32)
  // With many marks it is as long as those need.
  expect(bodyAt(1, { ...there, count: 9 }, { edge: 'top' }).length).toBe(
    bodyAt(1, { ...there, count: 9, notch: null }, { edge: 'top' }).length,
  )
})

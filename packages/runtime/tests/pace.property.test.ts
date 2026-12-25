/**
 * How much of a film is on its way at once (TERM-174), over links of every rate and length the pace
 * is said to fill (what a link holds in a round trip under 1 MiB): the link is kept busy, and what
 * waits in it, a chat's answer behind it, stays short, by a byte stream and by slices. The same on a
 * link that changes, with a computer slow to open the first file, and with several films at once; a
 * connection made anew starts a pace anew.
 */
import { describe, expect, test } from 'bun:test'
import { assert, asyncProperty, constantFrom, integer, tuple } from 'fast-check'

import { bySlices } from '../src/files/by-slices.ts'
import { byStream } from '../src/files/by-stream.ts'
import { FileLink } from '../src/files/link.ts'
import { FIRST, MOST, Pace } from '../src/files/pace.ts'
import type { Shape } from './support/shaped-link.ts'
import { Clock, shapedLink } from './support/shaped-link.ts'

type Way = 'stream' | 'slices'

/** `films` read over the link for `ms`, their player taking all: what came and what waited. */
async function played(shape: Shape, ms: number, way: Way, films = 1) {
  const clock = new Clock()
  const net = shapedLink(clock, shape, { size: 4e9, modified: 1 })
  const link = new FileLink(net.streams, new Pace(() => clock.now))
  let all = 0
  for (let film = 0; film < films; film += 1) {
    const from = film * 1e9
    let at = from
    const asked = { target: { root: '/', path: 'a.mp4' }, span: { from } }
    const heard = {
      opened: () => undefined,
      bytes: (bytes: Uint8Array) => {
        at += bytes.length
        all += bytes.length
        reading.took(at)
      },
      ended: () => undefined,
    }
    const reading =
      way === 'stream'
        ? byStream({ streams: net.streams, pace: link.pace }, asked, heard, () => undefined)
        : bySlices({ link, request: net.request }, asked, heard, String)
  }
  const marks: { at: number; all: number; wait: number }[] = []
  for (let at = 0; at <= ms; at += 25) clock.at(at, () => marks.push({ at, all, wait: net.wait() }))
  await clock.run(ms)
  const over = (from: number, to: number) => marks.filter(({ at }) => at >= from && at <= to)
  return {
    /** The part of what the link carries that was the films'. */
    use: (from: number, to: number) => {
      const [first, last] = [over(from, to)[0], over(from, to).at(-1)]
      if (first === undefined || last === undefined) return 0
      let carries = 0
      for (let at = first.at; at < last.at; at += 5) carries += shape.rate(at) * 125 * 5
      return (last.all - first.all) / carries
    },
    /** How long an answer waits in the link, ms: at its 95th percentile. */
    wait: (from: number, to: number) => {
      const waits = over(from, to)
        .map(({ wait }) => wait)
        .toSorted((one, other) => one - other)
      return waits[Math.floor(waits.length * 0.95)] ?? 0
    },
    width: link.pace.width,
  }
}

const flat = (rate: number, trip: number): Shape => ({ rate: () => rate, trip: () => trip })

/** What waits by the rule: the slack (a third of the trip, or 60 ms), and the time of a record and a
 *  frame, by which the rate is known. */
const mayWait = (rate: number, trip: number): number =>
  Math.max(60, trip / 3) + ((65_519 + 16_384) * 8) / (rate * 1000)

const WAYS: readonly Way[] = ['stream', 'slices']

describe('what is on its way', () => {
  test('keeps any link in its range busy, and what waits in it short', async () => {
    const links = tuple(integer({ min: 2, max: 200 }), integer({ min: 10, max: 300 })).filter(
      ([rate, trip]) => rate * 125 * (trip + Math.max(60, trip / 3)) < MOST * 1.15,
    )
    await assert(
      asyncProperty(links, constantFrom(...WAYS), async ([rate, trip], way) => {
        const link = await played(flat(rate, trip), 9_000, way)
        expect(link.use(3_000, 9_000)).toBeGreaterThan(0.85)
        expect(link.wait(3_000, 9_000)).toBeLessThan(mayWait(rate, trip) * 1.25)
      }),
      { numRuns: 60, seed: 174 },
    )
  }, 60_000)

  test('is never more than its bound, however far the link', async () => {
    for (const way of WAYS) expect((await played(flat(200, 300), 6_000, way)).width).toBe(MOST)
  })

  test('follows a link that changes: another network, a slower one', async () => {
    for (const way of WAYS) {
      const longer = { rate: () => 20, trip: (at: number) => (at < 5_000 ? 40 : 150) }
      expect((await played(longer, 16_000, way)).use(8_000, 16_000)).toBeGreaterThan(0.85)
      const slower = { rate: (at: number) => (at < 5_000 ? 20 : 4), trip: () => 60 }
      const link = await played(slower, 16_000, way)
      expect(link.use(8_000, 16_000)).toBeGreaterThan(0.85)
      expect(link.wait(8_000, 16_000)).toBeLessThan(260)
    }
  })

  test('is not misled by a computer whose disk was asleep', async () => {
    for (const way of WAYS) {
      const asleep = { ...flat(5, 60), disk: (opens: number) => (opens === 0 ? 1_500 : 0) }
      const link = await played(asleep, 16_000, way)
      expect(link.use(6_000, 16_000)).toBeGreaterThan(0.85)
      expect(link.wait(6_000, 16_000)).toBeLessThan(mayWait(5, 60) * 1.5)
    }
  })

  test('is one for all the films of the connection', async () => {
    for (const way of WAYS) {
      const link = await played(flat(20, 150), 12_000, way, 3)
      expect(link.use(3_000, 12_000)).toBeGreaterThan(0.85)
      expect(link.wait(3_000, 12_000)).toBeLessThan(mayWait(20, 150) * 1.5)
    }
  })

  test('starts anew with a connection', () => {
    expect(new FileLink(null, new Pace()).pace.width).toBe(FIRST)
  })
})

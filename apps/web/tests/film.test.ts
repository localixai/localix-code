/**
 * A film in the page (TERM-174), asked as the players of Chrome, Firefox and WebKit ask it (their
 * requests as they were recorded, the iPhone's among them), and what that costs the computer: one read
 * for a start and two with the index at the end, one for a jump, none for the way back; nothing read
 * twice; nothing read once it is closed or enough; the page's memory bounded. A connection that goes
 * is not the player's to know, and a file that changed is never mixed with the one before.
 */
import { describe, expect, test } from 'bun:test'

import { Film } from '../src/host/film/film.ts'
import { MOST, Shelf } from '../src/host/film/shelf.ts'
import { filmComputer, taking } from './support/film-computer.ts'

const SIZE = 93_385_569
const OF = 240

function filmOf(size = SIZE, shelf = new Shelf()) {
  const computer = filmComputer(size)
  const seen = { changed: 0, clock: 0 }
  const film = new Film({
    read: computer.read,
    shelf,
    changed: () => (seen.changed += 1),
    clock: () => seen.clock,
  })
  /** One request of a player, `bytes` of it taken before it is let go. */
  const request = async (from: number, to: number, bytes: number) => {
    const one = taking(film.ask(from, to), from, bytes)
    await computer.run(() => one.got.bytes >= bytes)
    one.close()
    expect(one.got.wrong).toBe(0)
    return one.got.bytes
  }
  const says = (at: number, over: object = {}) =>
    film.told({ at, of: OF, ahead: 10, waits: false, played: true, seeks: false, ...over })
  return { computer, film, shelf, seen, request, says }
}

const reads = ({ computer }: ReturnType<typeof filmOf>) => computer.said.reads.length

/** A start as each player asks it: from, up to, and how much it takes. */
const STARTS: Readonly<Record<string, readonly (readonly [number, number, number])[]>> = {
  chrome: [
    [0, SIZE, 1_280_000],
    [1_277_952, SIZE, 1_000_000],
  ],
  firefox: [[0, SIZE, 4_000_000]],
  webkit: [
    [0, 2, 2],
    [0, SIZE, 260_000],
    [262_144, SIZE, 3_000_000],
  ],
}
const ENDS: typeof STARTS = {
  chrome: [
    [0, SIZE, 30_000],
    [93_159_424, SIZE, 226_145],
    [32_768, SIZE, 1_050_000],
  ],
  iphone: [
    [0, 2, 2],
    [0, SIZE, 30_000],
    [93_126_656, SIZE, 130_000],
    [93_323_264, SIZE, 62_305],
    [93_257_728, 93_323_264, 65_536],
    [32_768, 93_126_656, 3_000_000],
  ],
}

describe('what a player asks costs the computer', () => {
  for (const [name, asks] of Object.entries(STARTS))
    test(`${name}: one read for a start, one for a jump, none for the way back`, async () => {
      const at = filmOf()
      for (const [from, to, bytes] of asks) await at.request(from, to, bytes)
      expect(reads(at)).toBe(1)
      at.says(1)
      at.says(192, { seeks: true, waits: true })
      await at.request(74_711_040, SIZE, 2_800_000)
      expect(reads(at)).toBe(2)
      // The one from the start ended with the jump: nobody wants it.
      expect(at.computer.live().length).toBe(1)
      // What was on its way comes; from here on the way back alone could ask.
      await at.computer.run()
      const { bytes } = at.computer.said
      at.says(3, { seeks: true, waits: true })
      await at.request(983_040, 1_048_576, 65_536)
      await at.request(753_664, SIZE, 300_000)
      expect([reads(at), at.computer.said.bytes - bytes]).toEqual([2, 0])
    })

  for (const [name, asks] of Object.entries(ENDS))
    test(`${name}: two reads for a start with the index at the end`, async () => {
      const at = filmOf()
      for (const [from, to, bytes] of asks) await at.request(from, to, bytes)
      expect(reads(at)).toBe(2)
    })

  test('a start sends little past what the player took', async () => {
    const at = filmOf()
    await at.request(0, SIZE, 1_000_000)
    await at.computer.run()
    expect(at.computer.said.bytes).toBeLessThan(1_400_000)
  })

  test('closed, nothing more is read and nothing is kept', async () => {
    const at = filmOf()
    await at.request(0, SIZE, 1_000_000)
    at.film.stop()
    const { bytes } = at.computer.said
    await at.computer.run()
    expect(at.computer.said.bytes).toBe(bytes)
    expect([at.computer.live().length, at.shelf.held]).toEqual([0, 0])
    expect(await at.film.ask(0, SIZE).next(1024).catch(String)).toContain('closed')
  })
})

describe('a film held in the page', () => {
  test('keeps no more than its bound, however much of it was played', async () => {
    const at = filmOf()
    await at.request(0, SIZE, 80_000_000)
    expect(at.shelf.held).toBeLessThanOrEqual(MOST)
    expect(at.shelf.held).toBeGreaterThan(MOST - 100_000)
  })

  test('gives no more once the player has enough, and goes on as it plays or waits', async () => {
    const at = filmOf()
    const one = taking(at.film.ask(0, SIZE), 0, SIZE)
    at.says(0)
    await at.computer.run()
    // Half a minute of the film, by its mean rate.
    const first = one.got.bytes
    expect(first).toBeGreaterThan((30 * SIZE) / OF - 100_000)
    expect(first).toBeLessThan((30 * SIZE) / OF + 700_000)
    at.says(3)
    await at.computer.run()
    expect(one.got.bytes).toBe(first)
    at.says(9)
    await at.computer.run()
    expect(one.got.bytes).toBeGreaterThan(first + 2_000_000)
    const second = one.got.bytes
    at.says(10, { waits: true })
    await at.computer.run(() => one.got.bytes > second + 1_000_000)
    expect(one.got.bytes).toBeGreaterThan(second)
    one.close()
  })

  test('counts what a player has already where it comes back to: it asks for more past that', async () => {
    const at = filmOf()
    await at.request(0, SIZE, 12_000_000)
    // Back from elsewhere to the second second, 30 s of which it says it has.
    at.says(1, { ahead: 30, seeks: true, waits: true })
    at.says(1, { ahead: 30 })
    const one = taking(at.film.ask(12_000_000, SIZE), 12_000_000, SIZE)
    await at.computer.run()
    expect(one.got.bytes).toBeLessThan(700_000)
    one.close()
  })

  test('believes a player held for long that has little left: this part is heavier', async () => {
    const at = filmOf()
    const one = taking(at.film.ask(0, SIZE), 0, SIZE)
    at.says(0)
    await at.computer.run()
    const first = one.got.bytes
    at.seen.clock = 500
    at.says(1, { ahead: 2 })
    await at.computer.run()
    expect(one.got.bytes).toBe(first)
    at.seen.clock = 1500
    at.says(2, { ahead: 2 })
    await at.computer.run()
    expect(one.got.bytes).toBeGreaterThan(first + 8_000_000)
    one.close()
  })

  test('an ask a player forgot is let go for a new one', async () => {
    const at = filmOf()
    const forgot = Array.from({ length: 5 }, () => at.film.ask(0, SIZE))
    expect(await forgot[0]?.next(1024)).toBeNull()
    const last = taking(forgot[4] ?? at.film.ask(0, SIZE), 0, 100_000)
    await at.computer.run()
    expect(last.got.bytes).toBeGreaterThanOrEqual(100_000)
  })

  test('two places at once are two reads; a third takes the oldest’s, and none is starved', async () => {
    const at = filmOf()
    const places = [0, 30_000_000, 60_000_000]
    const all = places.map((from) => taking(at.film.ask(from, from + 1_000_000), from, 1_000_000))
    await at.computer.run()
    expect(all.map(({ got }) => got.bytes)).toEqual([1_000_000, 1_000_000, 1_000_000])
    expect(at.computer.live().length).toBeLessThanOrEqual(2)
  })
})

describe('what happens to a film on the way', () => {
  test('a connection that goes is not the player’s to know: the read goes on where it was', async () => {
    const at = filmOf()
    const one = taking(at.film.ask(0, SIZE), 0, 3_000_000)
    await at.computer.run(() => one.got.bytes > 1_000_000)
    at.computer.cut()
    await at.computer.run(() => one.got.bytes >= 3_000_000)
    expect(one.got).toMatchObject({ failed: '', wrong: 0 })
    expect(at.computer.said.reads[1]?.from).toBeGreaterThan(1_000_000)
    one.close()
    // Nobody waits for more: what is cut now is read again only as somebody does.
    at.computer.cut()
    await at.computer.run()
    expect(reads(at)).toBe(2)
  })

  test('a file that changed ends the film, and never mixes with the one before', async () => {
    const at = filmOf()
    await at.request(0, SIZE, 100_000)
    at.computer.file.modified = 2
    const later = taking(at.film.ask(50_000_000, SIZE), 50_000_000, 100_000)
    await at.computer.run()
    expect([at.seen.changed, later.got.bytes]).toEqual([1, 0])
    expect(later.got.failed).toContain('changed')
  })

  test('a file that cannot be read says why', async () => {
    const film = new Film({
      read: (_span, heard) => {
        queueMicrotask(() => heard.ended({ note: 'That is not a file.' }))
        return { took: () => undefined, reach: () => 0, close: () => undefined }
      },
      shelf: new Shelf(),
      changed: () => undefined,
    })
    expect(await film.known.catch(String)).toContain('That is not a file.')
  })
})

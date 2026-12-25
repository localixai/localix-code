/**
 * A device's live screen in the page (TERM-183): the way to it found by its connection, its bytes
 * shown and let on as they are taken, the same by an address and by a stream; and what follows each
 * end: the screen's own is said, a way that went while live is made anew, once the computer is
 * reached where it is not, and an address that never showed anything is said and not asked for again.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { ScreenHeard, ScreenWay } from '@localix-code/runtime'
import { Window } from 'happy-dom'

import { liveScreen } from '../src/host/screen/live-screen.ts'

const had = globalThis.document
beforeAll(() => {
  Object.assign(globalThis, { document: new Window().document })
})
afterAll(() => {
  Object.assign(globalThis, { document: had })
})

const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve()
}

function framed(type: number, body: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(5 + body.length)
  new DataView(bytes.buffer).setUint32(0, 1 + body.length)
  bytes[4] = type
  bytes.set(body, 5)
  return bytes
}
const words = (said: object) => new TextEncoder().encode(JSON.stringify(said))

const SHAPE = framed(
  1,
  words({
    codec: 'avc1.64002a',
    width: 804,
    height: 1748,
    screen: { width: 1206, height: 2622 },
    os: 'ios',
    name: 'phone',
    description: '',
  }),
)
/** A whole picture, its number 1. */
const PICTURE = framed(2, Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 7))
const PAUSE = 18
const RESUME = 19

type Way = 'address' | 'stream' | ScreenWay

/** A screen over `ways` in turn, the last again and again: each opened is heard and spoken by the
 *  test, and every picture is drawn as it comes. */
function rig(...ways: readonly Way[]) {
  const opened: { readonly heard: ScreenHeard; readonly said: number[]; open: boolean }[] = []
  const spoken: { again?: () => void } = {}
  let [turn, ended] = [0, false]
  const stream = (heard: ScreenHeard) => {
    const one = { heard, said: [] as number[], open: true }
    opened.push(one)
    return {
      send: (bytes: Uint8Array) => void one.said.push(bytes[4] ?? 0),
      close: () => void (one.open = false),
    }
  }
  const found: Readonly<Record<string, ScreenWay>> = {
    address: { address: 'ws://127.0.0.1:1/a' },
    stream: { stream },
  }
  const screen = liveScreen({
    way: () => {
      const way = ways[Math.min(turn, ways.length - 1)] ?? 'address'
      turn += 1
      return Promise.resolve(typeof way === 'string' ? (found[way] as ScreenWay) : way)
    },
    reached: (listener) => {
      spoken.again = listener
      return () => undefined
    },
    address: () => stream,
    drawing: () => ({
      canvas: document.createElement('canvas'),
      decoder: (_config, told) => ({
        decode: ({ number }) => told.drawn(number),
        close: () => undefined,
      }),
      end: () => (ended = true),
    }),
  })
  const last = () => opened.at(-1) as (typeof opened)[number]
  return {
    screen,
    opened,
    last,
    standing: () => screen.now().standing,
    turns: () => turn,
    over: () => ended,
    reach: () => spoken.again?.(),
    /** The screen shown and its first picture come. */
    live: async () => {
      await settle()
      screen.show(804, 1748)
      let taken = 0
      last().heard.bytes(SHAPE, () => (taken += 1))
      last().heard.bytes(PICTURE, () => (taken += 1))
      expect(taken).toBe(2)
    },
  }
}

describe('a live screen', () => {
  test('is live from its first picture, with the device’s own shape, by either way', async () => {
    for (const way of ['address', 'stream'] as const) {
      const { screen, live, standing } = rig(way)
      expect(standing()).toEqual({ kind: 'opening' })
      await live()
      expect(standing()).toEqual({ kind: 'live' })
      expect(screen.now().shape).toEqual({ width: 1206, height: 2622, corner: 0, os: 'ios' })
    }
  })

  test('says nobody looks, and that somebody does again', async () => {
    const { screen, last, live } = rig('address')
    await settle()
    expect(last().said).toEqual([PAUSE])
    await live()
    screen.hide()
    screen.show(804, 1748)
    expect(last().said.filter((type) => type === PAUSE || type === RESUME)).toEqual([
      PAUSE,
      RESUME,
      PAUSE,
      RESUME,
    ])
  })

  test('says its own end, and opens again only when asked', async () => {
    const { screen, last, reach, turns, standing } = rig('address')
    await settle()
    last().heard.ended({ over: 'No twin named phone.' })
    reach()
    await settle()
    expect(standing()).toEqual({ kind: 'ended', why: 'No twin named phone.' })
    expect(turns()).toBe(1)
    screen.again()
    await settle()
    expect(standing()).toEqual({ kind: 'opening' })
    expect(turns()).toBe(2)
  })

  test('makes a live one’s way anew as it goes, its last shape kept', async () => {
    for (const way of ['address', 'stream'] as const) {
      const { screen, last, live, turns, standing } = rig(way)
      await live()
      const first = last()
      first.heard.ended({ lost: true })
      expect(standing()).toEqual({ kind: 'lost' })
      expect(screen.now().shape).not.toBeNull()
      await live()
      expect(turns()).toBe(2)
      expect(standing()).toEqual({ kind: 'live' })
      // The old way's last words are nothing now.
      first.heard.ended({ over: null })
      expect(standing()).toEqual({ kind: 'live' })
    }
  })

  test('says an address that never showed anything, and asks for no other', async () => {
    const { last, turns, standing } = rig('address')
    await settle()
    last().heard.ended({ lost: true })
    await settle()
    expect(turns()).toBe(1)
    expect(standing().kind).toBe('ended')
  })

  test('waits for the computer where there is no connection', async () => {
    const { reach, opened, standing } = rig({ none: { lost: true } }, 'address')
    await settle()
    expect(standing()).toEqual({ kind: 'lost' })
    reach()
    await settle()
    expect(opened.length).toBe(1)
  })

  test('closed, lets its way and its canvas go', async () => {
    const { screen, last, live, over } = rig('stream')
    await live()
    screen.close()
    expect(last().open).toBe(false)
    expect(over()).toBe(true)
  })
})

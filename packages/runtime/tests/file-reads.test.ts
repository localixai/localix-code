/**
 * A part of a file read as it goes (TERM-174), by whatever the connection has: a byte stream of its
 * own; slices where the computer serves none (asked once a connection), where its owner is to be
 * asked, or where there are no streams at all, the computer's answers let further ahead only while
 * they last. A read cut goes on over the next connection; another file is said; a refusal is in words.
 */
import { describe, expect, test } from 'bun:test'
import { RpcError } from '@localix-ai/localixd-sdk'
import type { FileSpan, ReadEnd, Stamp } from '@localix-code/contracts'

import type { Request } from '../src/daemon-files.ts'
import type { StreamHeard, StreamLink, StreamSource } from '../src/files/link.ts'
import { FileReads } from '../src/files/reads.ts'
import { byteOf, Clock, shapedLink } from './support/shaped-link.ts'

const TARGET = { root: '/work', path: 'a.mp4' }
const shape = { rate: () => 50, trip: () => 40 }

const always = (streams: StreamLink): StreamSource => ({
  standing: (then) => {
    then(streams)
    return () => undefined
  },
})

const readsOf = (clock: Clock, request: Request, source: StreamSource | null) =>
  new FileReads(request, source, undefined, () => clock.now)

/** Reads `span`, taking all of it, and says what came. */
function reading(reads: FileReads, span: FileSpan, taking = true) {
  const got = { bytes: 0, wrong: 0, stamp: null as Stamp | null, end: null as ReadEnd | null }
  const read = reads.read(
    { target: TARGET, span },
    {
      opened: (stamp) => (got.stamp = stamp),
      bytes: (bytes) => {
        if (bytes[0] !== byteOf(span.from + got.bytes)) got.wrong += 1
        got.bytes += bytes.length
        if (taking) read.took(span.from + got.bytes)
      },
      ended: (end) => (got.end = end),
    },
    (error) => `refused: ${error.message}`,
  )
  return { got, read }
}

const settled = () => new Promise((done) => setTimeout(done, 0))

function link(size: number) {
  const clock = new Clock()
  const net = shapedLink(clock, shape, { size, modified: 7 })
  return { clock, net }
}

/** `streams` whose computer refuses `files` with `code`. */
function refusing(clock: Clock, streams: StreamLink, code: number) {
  const said = { asked: 0 }
  const open: StreamLink['open'] = (_service, _params, heard: StreamHeard) => {
    said.asked += 1
    clock.at(clock.now + 40, () => heard.closed(code, 'refused'))
    return {
      send: () => undefined,
      end: () => undefined,
      grant: () => undefined,
      close: () => undefined,
    }
  }
  return { said, streams: { ...streams, open } }
}

describe('a part of a file read as it goes', () => {
  test('comes by one byte stream, from the place asked to the one named', async () => {
    const { clock, net } = link(5_000_000)
    const reads = readsOf(clock, net.request, always(net.streams))
    const { got } = reading(reads, { from: 1_000_000, to: 3_000_000 })
    await clock.run(5_000)
    expect(got).toEqual({
      bytes: 2_000_000,
      wrong: 0,
      stamp: { size: 5_000_000, modified: 7 },
      end: { whole: true },
    })
    expect([net.said.streams.length, net.said.slices]).toEqual([1, 0])
    expect(net.said.streams[0]).toMatchObject({ ...TARGET, offset: 1_000_000, length: 2_000_000 })
  })

  test('not taken, it stops at what may be on its way; at first, at what was named', async () => {
    const { clock, net } = link(5_000_000)
    const read = async (span: FileSpan) => {
      const { got } = reading(readsOf(clock, net.request, always(net.streams)), span, false)
      await clock.run(clock.now + 5_000)
      return got.bytes
    }
    expect(await read({ from: 0 })).toBe(262_144)
    expect(await read({ from: 0, first: 65_536 })).toBe(65_536)
  })
})

describe('a part read by slices', () => {
  test('from a computer that serves none, by slices, which is asked once a connection', async () => {
    const { clock, net } = link(3_000_000)
    const { said, streams } = refusing(clock, net.streams, 404)
    const reads = readsOf(clock, net.request, always(streams))
    const first = reading(reads, { from: 0 })
    await clock.run(5_000)
    const second = reading(reads, { from: 1_000_000 })
    await clock.run(10_000)
    expect([first.got.bytes, first.got.end]).toEqual([3_000_000, { whole: true }])
    expect([second.got.bytes, second.got.wrong]).toEqual([2_000_000, 0])
    expect(said.asked).toBe(1)
  })

  test('where the owner is to be asked, by slices, and the stream is asked for again', async () => {
    const { clock, net } = link(1_000_000)
    const { said, streams } = refusing(clock, net.streams, 403)
    const reads = readsOf(clock, net.request, always(streams))
    const one = reading(reads, { from: 0 })
    await clock.run(5_000)
    reading(reads, { from: 0 })
    await clock.run(10_000)
    expect([one.got.bytes, said.asked]).toEqual([1_000_000, 2])
  })

  test('slices let the computer’s answers further ahead only while they last', async () => {
    const clock = new Clock()
    const net = shapedLink(
      clock,
      { rate: () => 50, trip: () => 100 },
      { size: 30_000_000, modified: 7 },
    )
    const { streams } = refusing(clock, net.streams, 404)
    const { got, read } = reading(readsOf(clock, net.request, always(streams)), { from: 0 })
    await clock.run(3_000)
    expect(net.said.acp).toBeGreaterThan(600_000)
    expect(got.bytes).toBeGreaterThan(5_000_000)
    read.close()
    expect(net.said.acp).toBe(262_144)
  })
})

describe('why a read ends', () => {
  test('cut with its connection, it says so; the next waits for one', async () => {
    const up: (() => void)[] = []
    const { clock, net } = link(1_000_000)
    let away = true
    const request = ((method: '_ai.localix/files/read', params: Parameters<Request>[1]) =>
      away
        ? Promise.reject(new Error('gone'))
        : net.request(method, params as never)) as unknown as Request
    const reads = new FileReads(request, null, (listener) => up.push(listener))
    const one = reading(reads, { from: 0 })
    await settled()
    expect(one.got.end).toEqual({ cut: true })
    const two = reading(reads, { from: 0 })
    const closed = reading(reads, { from: 0 })
    closed.read.close()
    await settled()
    expect(two.got).toMatchObject({ bytes: 0, end: null })
    away = false
    for (const each of up) each()
    await clock.run(5_000)
    expect([two.got.bytes, two.got.end, closed.got.bytes]).toEqual([1_000_000, { whole: true }, 0])
  })

  test('another file under a read by slices is said, never mixed in', async () => {
    const { clock, net } = link(5_000_000)
    const { got } = reading(readsOf(clock, net.request, null), { from: 0 })
    clock.at(300, () => (net.file.modified = 8))
    await clock.run(5_000)
    expect(got.end).toEqual({ changed: true })
    expect(got.bytes).toBeLessThan(5_000_000)
  })

  test('a refusal is in words, by a stream and by a slice', async () => {
    const { clock, net } = link(1_000)
    const gone = refusing(clock, net.streams, 410)
    const one = reading(readsOf(clock, net.request, always(gone.streams)), { from: 0 })
    const no = (() => Promise.reject(new RpcError(-32002, 'no', { kind: 'missing' }))) as Request
    const two = reading(new FileReads(no, null), { from: 0 })
    await clock.run(100)
    await settled()
    expect(one.got.end).toEqual({ note: 'Nothing is there any more.' })
    expect(two.got.end).toEqual({ note: 'refused: no' })
  })

  test('an empty file is whole at once', async () => {
    for (const source of [true, false]) {
      const { clock, net } = link(0)
      const { got } = reading(readsOf(clock, net.request, source ? always(net.streams) : null), {
        from: 0,
      })
      await clock.run(1_000)
      expect(got).toMatchObject({ bytes: 0, end: { whole: true } })
    }
  })
})

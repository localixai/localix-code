/**
 * A film of a computer elsewhere served to this device's own player (TERM-174): the parts it asks
 * for and no more, from any place, one request after another; nothing without the file's own name;
 * a part that cannot be read ends the connection, and the listener goes with the last file.
 */
import { expect, test } from 'bun:test'

import type { ConnHeard, Loopback, LoopbackConn } from '../src/host/far-ports.ts'
import { askedOf, mediaServer, spanOf } from '../src/host/media-server.ts'

const span = (range: string | null) => {
  const at = spanOf(range, 1000)
  return at === null ? null : [at.from, at.to, at.part]
}

test('a range names its bytes: from a place, up to one, the last ones; past the end is none', () => {
  expect(span(null)).toEqual([0, 1000, false])
  expect(span('bytes=0-')).toEqual([0, 1000, true])
  expect(span('bytes=200-299')).toEqual([200, 300, true])
  expect(span('bytes=900-5000')).toEqual([900, 1000, true])
  expect(span('bytes=-100')).toEqual([900, 1000, true])
  expect(span('bytes=1000-')).toBeNull()
  // What does not read as one range is the whole file, as HTTP has it.
  expect(span('bytes=0-1,5-6')).toEqual([0, 1000, false])
})

test('a request reads by its first line, its range in any case; anything else is refused', () => {
  expect(askedOf('GET /abc HTTP/1.1\r\nHost: x\r\nRANGE: bytes=1-')).toEqual({
    method: 'GET',
    name: 'abc',
    range: ' bytes=1-',
  })
  expect(askedOf('hello')).toBeNull()
})

/** A loopback a test speaks to as a player does. */
function device() {
  let opened: ((conn: LoopbackConn) => ConnHeard) | null = null
  const at = { listening: 0 }
  const loopback: Loopback = {
    listen: async (_key, _port, heard) => {
      opened = heard
      at.listening += 1
      return { at: 4000, stop: () => (at.listening -= 1) }
    },
  }
  const connect = () => {
    const got = { text: '', bytes: 0, dropped: false }
    const heard = opened?.({
      write: async (bytes) => {
        got.bytes += bytes.length
        got.text += new TextDecoder('latin1').decode(bytes)
      },
      end: () => undefined,
      drop: () => (got.dropped = true),
      took: () => undefined,
    })
    /** Asks, and waits until what came satisfies `done`. */
    const ask = async (text: string, done: () => boolean) => {
      heard?.bytes(new TextEncoder().encode(text))
      for (let turn = 0; turn < 1000 && !done(); turn += 1) await Promise.resolve()
    }
    return { got, ask }
  }
  return { loopback, connect, at }
}

const oneByte = async () => ({ data: new Uint8Array(1), size: 1, modified: 1 })

const SIZE = 3_000_000
const nameOf = (url: string) => new URL(url).pathname

test('a player gets the part it asks for, read as it is sent, and asks again on the same connection', async () => {
  const { loopback, connect, at } = device()
  const read: number[][] = []
  const serve = mediaServer(loopback)
  const film = await serve(
    async (offset, length) => {
      read.push([offset, length])
      return { data: new Uint8Array(length).fill(65), size: SIZE, modified: 1 }
    },
    'video/mp4',
    SIZE,
  )
  expect(film.url).toMatch(/^http:\/\/127\.0\.0\.1:4000\/[0-9a-f]{48}$/)
  const { got, ask } = connect()
  await ask(
    `GET ${nameOf(film.url)} HTTP/1.1\r\nRange: bytes=2999000-\r\n\r\n`,
    () => got.bytes > 1000,
  )
  expect(got.text).toStartWith('HTTP/1.1 206 Partial Content')
  expect(got.text).toContain('Content-Range: bytes 2999000-2999999/3000000')
  expect(got.text).toContain('Content-Length: 1000')
  expect(got.text.split('\r\n\r\n')[1]?.length).toBe(1000)
  expect(read).toEqual([[2_999_000, 1000]])
  got.text = ''
  got.bytes = 0
  await ask(`GET ${nameOf(film.url)} HTTP/1.1\r\n\r\n`, () => got.bytes > SIZE)
  expect(got.text).toStartWith('HTTP/1.1 200 OK')
  expect(got.bytes).toBeGreaterThan(SIZE)
  // The first part is small, so the film starts soon.
  expect(read[1]).toEqual([0, 256 * 1024])
  film.stop()
  await Promise.resolve()
  expect(at.listening).toBe(0)
})

test('a name nobody was given finds nothing, and neither does a film whose tab closed', async () => {
  const { loopback, connect } = device()
  const serve = mediaServer(loopback)
  const one = await serve(oneByte, 'audio/mpeg', 1)
  const other = await serve(oneByte, 'audio/mpeg', 1)
  one.stop()
  const { got, ask } = connect()
  await ask(`GET ${nameOf(one.url)} HTTP/1.1\r\n\r\nGET /guess HTTP/1.1\r\n\r\n`, () =>
    /404[^]*404/.test(got.text),
  )
  expect(got.text.match(/404 Not Found/g)?.length).toBe(2)
  other.stop()
})

test('a part that cannot be read ends the connection rather than play something else', async () => {
  const { loopback, connect } = device()
  const film = await mediaServer(loopback)(
    () => Promise.reject(new Error('away')),
    'video/mp4',
    SIZE,
  )
  const { got, ask } = connect()
  await ask(`GET ${nameOf(film.url)} HTTP/1.1\r\n\r\n`, () => got.dropped)
  expect(got.dropped).toBe(true)
  film.stop()
})

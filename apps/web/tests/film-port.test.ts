/**
 * A film of a computer elsewhere served to this device's own player (TERM-174): the parts it asks
 * for and no more, from any place, one request after another; nothing without the file's own name;
 * a part that cannot be read ends the connection, and the listener goes with the last file.
 */
import { expect, test } from 'bun:test'

import type { ConnHeard, Loopback, LoopbackConn } from '../src/host/far-ports.ts'
import { askedOf, spanOf } from '../src/host/film/http.ts'
import { portDoor } from '../src/host/film/port-door.ts'
import { Shelf } from '../src/host/film/shelf.ts'
import { filmComputer } from './support/film-computer.ts'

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

const never = () => undefined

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

const SIZE = 3_000_000
const nameOf = (url: string) => new URL(url).pathname

/** A film of `size` bytes opened over `device`, its computer sending as it is asked. */
async function played(serve: ReturnType<typeof portDoor>, type = 'video/mp4', size = SIZE) {
  const computer = filmComputer(size)
  const [film] = await Promise.all([serve(computer.read, type, never), computer.run()])
  if (film === null) throw new Error('no way')
  return { film, computer }
}

test('a player gets the part it asks for, and asks again on the same connection', async () => {
  const { loopback, connect, at } = device()
  const { film, computer } = await played(portDoor(loopback, new Shelf()))
  expect(film.url).toMatch(/^http:\/\/127\.0\.0\.1:4000\/[0-9a-f]{48}$/)
  expect(film.stamp).toEqual({ size: SIZE, modified: 1 })
  const { got, ask } = connect()
  await Promise.all([
    ask(
      `GET ${nameOf(film.url)} HTTP/1.1\r\nRange: bytes=2999000-\r\n\r\n`,
      () => got.bytes > 1000,
    ),
    computer.run(),
  ])
  expect(got.text).toStartWith('HTTP/1.1 206 Partial Content')
  expect(got.text).toContain('Content-Range: bytes 2999000-2999999/3000000')
  expect(got.text).toContain('Content-Length: 1000')
  expect(got.text).toContain('Cache-Control: no-store')
  expect(got.text.split('\r\n\r\n')[1]?.length).toBe(1000)
  got.text = ''
  got.bytes = 0
  await ask(`GET ${nameOf(film.url)} HTTP/1.1\r\n\r\n`, () => true)
  await computer.run()
  await computer.run()
  expect(got.text).toStartWith('HTTP/1.1 200 OK')
  expect(got.bytes).toBeGreaterThan(SIZE)
  expect(film.given()).toBe(true)
  film.stop()
  await Promise.resolve()
  expect(at.listening).toBe(0)
})

test('a name nobody was given finds nothing, and neither does a film whose tab closed', async () => {
  const { loopback, connect } = device()
  const serve = portDoor(loopback, new Shelf())
  const one = await played(serve, 'audio/mpeg', 1)
  const other = await played(serve, 'audio/mpeg', 1)
  one.film.stop()
  const { got, ask } = connect()
  await ask(`GET ${nameOf(one.film.url)} HTTP/1.1\r\n\r\nGET /guess HTTP/1.1\r\n\r\n`, () =>
    /404[^]*404/.test(got.text),
  )
  expect(got.text.match(/404 Not Found/g)?.length).toBe(2)
  other.film.stop()
})

test('a film closed under its player ends the connection rather than play something else', async () => {
  const { loopback, connect } = device()
  const { film } = await played(portDoor(loopback, new Shelf()))
  const { got, ask } = connect()
  await ask(`GET ${nameOf(film.url)} HTTP/1.1\r\nRange: bytes=2000000-\r\n\r\n`, () => true)
  film.stop()
  await ask('', () => got.dropped)
  expect(got.dropped).toBe(true)
})

test('a file that cannot be read opens nothing, and the listener goes with it', async () => {
  const { loopback, at } = device()
  const serve = portDoor(loopback, new Shelf())
  const failed = serve(
    (_span, heard) => {
      queueMicrotask(() => heard.ended({ note: 'That is not a file.' }))
      return { took: never, reach: () => 0, close: never }
    },
    'video/mp4',
    never,
  )
  expect(await failed.catch(String)).toContain('That is not a file.')
  await Promise.resolve()
  expect(at.listening).toBe(0)
})

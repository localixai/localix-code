/**
 * A film played on this device through its own loopback (TERM-174; the phone's app and the Mac's):
 * the device's player asks an address there for the parts it wants (HTTP ranges), answered by the
 * film in the page (`film.ts`). One listener serves every film open, each under a name nobody can
 * guess (other programs of the device can reach a loopback port), and it goes with the last of them.
 *
 * It speaks only what a player asks of one file, one request after another on a connection. A part
 * too fast for its player waits by the connection's own pace.
 */
import type { OpenStream } from '@localix-code/ui'

import type { ConnHeard, Loopback, LoopbackConn } from '../far-ports.ts'
import { Film } from './film.ts'
import type { Asked } from './http.ts'
import { askedOf, fieldsOf, head, nothing, secret, spanOf } from './http.ts'
import type { Shelf } from './shelf.ts'

/** The longest request read: a player's few headers. */
const MOST_ASKED = 16 * 1024

/** What one write to the player holds at most: each is a round to the shell and back, which costs a
 *  phone more than its bytes. The next is written while one is taken. */
const PIECE = 256 * 1024

interface Served {
  readonly film: Film
  readonly type: string
}

/** What a connection does as its player goes: the ask it stands at is let go. */
interface Way {
  over: boolean
  leave: () => void
}

/** Answers one request on `conn`. */
async function answer(
  asked: Asked | null,
  films: ReadonlyMap<string, Served>,
  conn: LoopbackConn,
  way: Way,
): Promise<void> {
  if (asked === null) return conn.write(nothing('400 Bad Request'))
  const served = films.get(asked.name)
  if (served === undefined) return conn.write(nothing('404 Not Found'))
  if (asked.method !== 'GET' && asked.method !== 'HEAD')
    return conn.write(nothing('405 Method Not Allowed', 'Allow: GET, HEAD'))
  const { film, type } = served
  const { size } = await film.known
  const span = spanOf(asked.range, size)
  if (span === null)
    return conn.write(nothing('416 Range Not Satisfiable', `Content-Range: bytes */${size}`))
  await conn.write(head(span.part ? '206 Partial Content' : '200 OK', fieldsOf(type, span, size)))
  if (asked.method !== 'GET' || way.over) return undefined
  const ask = film.ask(span.from, span.to)
  way.leave = ask.close
  let left = span.to - span.from
  let taken: Promise<void> = Promise.resolve()
  for (let some = await ask.next(PIECE); some !== null; some = await ask.next(PIECE)) {
    left -= some.length
    const before = taken
    taken = conn.write(some)
    // Heard below, or in the next turn: never as nobody's.
    taken.catch(() => undefined)
    await before
  }
  await taken
  ask.close()
  // Let go for a newer ask before its end: the player is told, not left with a part of it.
  if (left > 0) throw new Error('the ask was let go')
  return undefined
}

/** One connection of the player: its requests answered one after another. */
function serve(films: ReadonlyMap<string, Served>, conn: LoopbackConn): ConnHeard {
  let text = ''
  const way: Way = { over: false, leave: () => undefined }
  let last: Promise<void> = Promise.resolve()
  const gone = () => {
    way.over = true
    way.leave()
  }
  const end = () => {
    gone()
    conn.drop()
  }
  return {
    bytes: (bytes) => {
      conn.took(bytes.length)
      text += new TextDecoder('latin1').decode(bytes)
      for (let at = text.indexOf('\r\n\r\n'); at >= 0; at = text.indexOf('\r\n\r\n')) {
        const asked = askedOf(text.slice(0, at))
        text = text.slice(at + 4)
        // A part that could not be read ends the connection: the player asks again, or says so.
        last = last.then(() => (way.over ? undefined : answer(asked, films, conn, way))).catch(end)
      }
      if (text.length > MOST_ASKED) end()
    },
    ended: () => void last.then(() => conn.end()),
    gone,
  }
}

/** The way this device plays a file as it comes, over its own `loopback`. */
export function portDoor(loopback: Loopback, shelf: Shelf): OpenStream {
  const films = new Map<string, Served>()
  let listening: ReturnType<Loopback['listen']> | null = null
  let count = 0
  const rest = () => {
    if (films.size > 0 || listening === null) return
    void listening.then(({ stop }) => stop())
    listening = null
  }
  return async (read, type, changed) => {
    const name = secret()
    const film = new Film({ read, shelf, changed })
    films.set(name, { film, type })
    // Any free port: nobody types this address.
    // Each listening is its own, so the end of the last never ends the next.
    if (listening === null) {
      count += 1
      listening = loopback.listen(`media-${count}`, 0, (conn) => serve(films, conn))
    }
    const mine = listening
    const stop = () => {
      film.stop()
      films.delete(name)
      rest()
    }
    try {
      const [{ at }, stamp] = await Promise.all([mine, film.known])
      const url = `http://127.0.0.1:${at}/${name}`
      return { url, stamp, stop, told: (now) => film.told(now), given: () => film.given > 0 }
    } catch (error) {
      // A port that could not be listened on is asked for anew by the next film.
      if (listening === mine) await mine.catch(() => (listening = null))
      stop()
      throw error
    }
  }
}

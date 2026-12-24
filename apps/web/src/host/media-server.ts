/**
 * A file of a computer played on this device as it comes (TERM-174): the device's own player asks an
 * address of the loopback for the parts it wants (HTTP ranges), and each part is read from the
 * computer then, over the window's connection to it. So a film starts before it is here and seeks
 * to a place that was never read. One listener serves every file open, each under a name nobody can
 * guess (other apps of the device can reach a loopback port), and it goes with the last of them.
 *
 * It speaks only what a player asks of one file: GET and HEAD, a single range, one request after
 * another on a connection. A part too slow for its player waits by the connection's own pace.
 */
import type { ReadSlice, Stream } from '@localix-code/ui'

import type { ConnHeard, Loopback, LoopbackConn } from './far-ports.ts'

/** How much is read at once: little at first, so a film starts soon, then more. */
const FIRST = 256 * 1024
const PART = 1024 * 1024
/** The longest request read: a player's few headers. */
const MOST_ASKED = 16 * 1024

interface Served {
  readonly read: ReadSlice
  readonly type: string
  readonly size: number
}

/** The bytes a request asks for, from `from` up to but not with `to`. */
interface Span {
  readonly from: number
  readonly to: number
  readonly part: boolean
}

/** The span a `Range` header names in a file of `size` bytes: the whole file without one, null for
 *  one that is past its end. A header that does not read is as none, as HTTP has it. */
export function spanOf(range: string | null, size: number): Span | null {
  const all = { from: 0, to: size, part: false }
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? '')
  if (asked === null) return all
  const [, first = '', last = ''] = asked
  if (first === '' && last === '') return all
  // `-500`: the last 500 bytes.
  const from = first === '' ? Math.max(0, size - Number(last)) : Number(first)
  const to = first === '' || last === '' ? size : Math.min(size, Number(last) + 1)
  return from >= size || to <= from ? null : { from, to, part: true }
}

interface Asked {
  readonly method: string
  readonly name: string
  readonly range: string | null
}

/** A request's first line and its range, from its head. */
export function askedOf(head: string): Asked | null {
  const [first = '', ...lines] = head.split('\r\n')
  const [method, target, version] = first.split(' ')
  if (method === undefined || target === undefined || !version?.startsWith('HTTP/1.')) return null
  const range = lines.find((line) => /^range:/i.test(line))
  return { method, name: target.slice(1), range: range?.slice(range.indexOf(':') + 1) ?? null }
}

const encoder = new TextEncoder()
const head = (status: string, lines: readonly string[]): Uint8Array =>
  encoder.encode([`HTTP/1.1 ${status}`, ...lines, 'Cache-Control: no-store', '', ''].join('\r\n'))
const nothing = (status: string, ...lines: string[]): Uint8Array =>
  head(status, [...lines, 'Content-Length: 0'])

/** Writes the bytes of `span` to `conn`, the next part read while the last one is taken. */
async function send(file: Served, span: Span, conn: LoopbackConn, gone: () => boolean) {
  const next = (at: number, most: number) =>
    at >= span.to ? null : file.read(at, Math.min(most, span.to - at))
  let at = span.from
  let coming = next(at, FIRST)
  while (coming !== null && !gone()) {
    const { data } = await coming
    if (data.length === 0) throw new Error('the file ended early')
    at += data.length
    coming = next(at, PART)
    // Read ahead and never waited on when the player goes: its failure is then nobody's.
    coming?.catch(() => undefined)
    await conn.write(data)
  }
}

/** Answers one request on `conn`. */
async function answer(
  asked: Asked | null,
  files: ReadonlyMap<string, Served>,
  conn: LoopbackConn,
  gone: () => boolean,
): Promise<void> {
  if (asked === null) return conn.write(nothing('400 Bad Request'))
  const file = files.get(asked.name)
  if (file === undefined) return conn.write(nothing('404 Not Found'))
  if (asked.method !== 'GET' && asked.method !== 'HEAD')
    return conn.write(nothing('405 Method Not Allowed', 'Allow: GET, HEAD'))
  const span = spanOf(asked.range, file.size)
  if (span === null)
    return conn.write(nothing('416 Range Not Satisfiable', `Content-Range: bytes */${file.size}`))
  await conn.write(
    head(span.part ? '206 Partial Content' : '200 OK', [
      `Content-Type: ${file.type}`,
      `Content-Length: ${span.to - span.from}`,
      'Accept-Ranges: bytes',
      'X-Content-Type-Options: nosniff',
      ...(span.part ? [`Content-Range: bytes ${span.from}-${span.to - 1}/${file.size}`] : []),
    ]),
  )
  if (asked.method === 'GET') await send(file, span, conn, gone)
}

/** One connection of the player: its requests answered one after another. */
function serve(files: ReadonlyMap<string, Served>, conn: LoopbackConn): ConnHeard {
  let text = ''
  let over = false
  let last: Promise<void> = Promise.resolve()
  const end = () => {
    over = true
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
        last = last
          .then(() => (over ? undefined : answer(asked, files, conn, () => over)))
          .catch(end)
      }
      if (text.length > MOST_ASKED) end()
    },
    ended: () => void last.then(() => conn.end()),
    gone: () => {
      over = true
    },
  }
}

const secret = (): string =>
  [...crypto.getRandomValues(new Uint8Array(24))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')

/** The way this device plays a file as it comes, over its own `loopback`. */
export function mediaServer(loopback: Loopback) {
  const files = new Map<string, Served>()
  let listening: ReturnType<Loopback['listen']> | null = null
  let count = 0
  const rest = () => {
    if (files.size > 0 || listening === null) return
    void listening.then(({ stop }) => stop())
    listening = null
  }
  return async (read: ReadSlice, type: string, size: number): Promise<Stream> => {
    const name = secret()
    files.set(name, { read, type, size })
    // Any free port: nobody types this address.
    // Each listening is its own, so the end of the last never ends the next.
    if (listening === null) {
      count += 1
      listening = loopback.listen(`media-${count}`, 0, (conn) => serve(files, conn))
    }
    const stop = () => {
      files.delete(name)
      rest()
    }
    try {
      const { at } = await listening
      return { url: `http://127.0.0.1:${at}/${name}`, stop }
    } catch (error) {
      listening = null
      stop()
      throw error
    }
  }
}

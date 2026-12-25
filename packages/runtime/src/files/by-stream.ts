/**
 * A part of a file read as a byte stream of the connection (localixd `docs/channels.md`, "Files"):
 * one question, then plain bytes for as long as they are taken, each let on its way as the
 * connection's pace has room (`pace.ts`). A place whose computer serves none of it, or lets this
 * device read there only once its owner said so, is handed to `refused` before anything came.
 */
import type { FileHeard, FileReading, FileSpan, ReadEnd, Stamp } from '@localix-code/contracts'

import type { StreamLink } from './link.ts'
import type { Pace } from './pace.ts'
import { FIRST, FRAME } from './pace.ts'

/** A file as localixd names it: a folder, and a path in it. */
export interface FileTarget {
  readonly root: string
  readonly path: string
}

/** The protocol's codes a read ends by, as what it means to who reads; any other is `UNREAD`. */
const ENDS: Readonly<Record<number, ReadEnd>> = {
  408: { cut: true },
  409: { changed: true },
  410: { note: 'Nothing is there any more.' },
  429: { note: 'Too many files are being read at once.' },
  503: { cut: true },
  /** The connection went (`transport-relay`'s `STREAM_LOST`). */
  4503: { cut: true },
}
const UNREAD: ReadEnd = { note: 'This file could not be read.' }
/** No such service, and not allowed without asking: read another way, if nothing came yet. */
const ELSEWHERE: ReadonlySet<number> = new Set([403, 404])

const words = new TextDecoder()

/** The file as the computer opened it; null for an answer that says none. */
function stampOf(answer: Uint8Array): Stamp | null {
  try {
    const said = JSON.parse(words.decode(answer)) as { size?: unknown; modified?: unknown }
    const { size, modified } = said
    return typeof size === 'number' && typeof modified === 'number' ? { size, modified } : null
  } catch {
    return null
  }
}

/** The smallest grant worth its own words: an eighth of the window, at most what a record holds. */
const stepOf = (window: number): number => Math.min(64 * 1024, window / 8)

export function byStream(
  { streams, pace }: { readonly streams: StreamLink; readonly pace: Pace },
  { target, span }: { readonly target: FileTarget; readonly span: FileSpan },
  heard: FileHeard,
  refused: (code: number) => void,
): FileReading {
  const { from, to } = span
  let [came, taken] = [from, from]
  /** Where the bytes asked for end, as far as it is known. */
  let end = to ?? Infinity
  let opened = false
  let over = false
  /** No more than the first bytes, until somebody takes any. */
  let early = span.first !== undefined
  const more = (): void => {
    if (over || early) return
    const upTo = Math.min(end, taken + flow.window())
    const bytes = upTo - limit
    if (bytes <= 0 || (bytes < stepOf(flow.window()) && upTo < end)) return
    limit = upTo
    flow.went(bytes)
    stream.grant(bytes)
  }
  const ended = (why: ReadEnd | null): void => {
    if (over) return
    over = true
    flow.leave()
    if (why !== null) heard.ended(why)
  }
  const flow = pace.join({ more, ask: () => streams.ping(), step: () => FRAME })
  let limit = from + Math.min(span.first ?? Infinity, flow.window(), end - from)
  flow.went(limit - from)
  const window = Math.max(1, Math.min(FIRST, limit - from))
  const stream = streams.open(
    'files',
    { ...target, offset: from, ...(to === undefined ? {} : { length: to - from }), window },
    {
      accepted: (answer) => {
        const stamp = stampOf(answer)
        if (stamp === null) {
          stream.close()
          return ended(UNREAD)
        }
        opened = true
        end = Math.min(end, Math.max(from, stamp.size))
        flow.missed(Math.max(0, limit - end))
        limit = Math.min(limit, end)
        return over ? undefined : heard.opened(stamp)
      },
      bytes: (bytes) => {
        if (over) return
        came += bytes.length
        flow.came(bytes.length)
        heard.bytes(bytes)
      },
      // A computer going away ends its streams too: only the last byte says that all came.
      done: () => ended(came >= end ? { whole: true } : { cut: true }),
      closed: (code) => {
        if (over) return
        if (opened || !ELSEWHERE.has(code)) return ended(ENDS[code] ?? UNREAD)
        ended(null)
        refused(code)
      },
    },
  )
  // The device sends nothing on it.
  stream.end()
  if (limit - from > window) stream.grant(limit - from - window)
  return {
    took: (upTo) => {
      early = false
      taken = Math.max(taken, upTo)
      more()
    },
    reach: () => flow.window(),
    close: () => {
      if (over) return
      ended(null)
      stream.close()
    },
  }
}

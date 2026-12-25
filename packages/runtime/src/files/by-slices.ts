/**
 * A part of a file read as slices (`_ai.localix/files/read`): the way where the connection has no
 * byte streams (the app's own socket) or the computer serves no `files` (an older localixd).
 * Several are asked at once, as many as the connection's pace has room for (`pace.ts`), and handed on
 * in order. A slice asked for cannot be taken back: one that comes after the end is let go.
 */
import type { FileHeard, FileReading, FileSpan, ReadEnd, Stamp } from '@localix-code/contracts'
import { RpcError } from '@localix-ai/localixd-sdk'

import { bytesOf } from '../base64.ts'
import type { Request } from '../daemon-files.ts'
import type { FileTarget } from './by-stream.ts'
import type { FileLink } from './link.ts'
import { FRAME } from './pace.ts'

/** The size of one: an eighth of the window, so that some are always on their way, within these. */
const LEAST = FRAME
const MOST = 128 * 1024

const partOf = (window: number): number => {
  const eighth = Math.min(MOST, Math.max(LEAST, window / 8))
  return eighth - (eighth % LEAST)
}

interface Slice extends Stamp {
  readonly bytes: Uint8Array
}

/** Up to `length` bytes of `target` from `offset`, with the whole file's size and time. */
export async function sliceOf(
  request: Request,
  target: FileTarget,
  offset: number,
  length: number,
): Promise<Slice> {
  const asked = { ...target, bytes: true, offset, length }
  const { data, size, modified } = await request('_ai.localix/files/read', asked)
  return { bytes: bytesOf(data ?? ''), size, modified }
}

export function bySlices(
  { link, request }: { readonly link: FileLink; readonly request: Request },
  { target, span }: { readonly target: FileTarget; readonly span: FileSpan },
  heard: FileHeard,
  /** Why the computer refused, in a sentence for the person. */
  why: (error: RpcError) => string,
): FileReading {
  const { from } = span
  let [asked, taken] = [from, from]
  let end = span.to ?? Infinity
  let stamp: Stamp | null = null
  let over = false
  /** The slices handed on so far, in the order they were asked. */
  let turn: Promise<void> = Promise.resolve()
  const ended = (last: ReadEnd | null): void => {
    if (over) return
    over = true
    flow.leave()
    link.slicing(-1)
    if (last !== null) heard.ended(last)
  }
  const failed = (error: unknown): void =>
    ended(error instanceof RpcError ? { note: why(error) } : { cut: true })
  /** Hands on the slice from `at`, in its turn. */
  const hand = (at: number, length: number, slice: Slice): void => {
    if (over) return
    const { size, modified, bytes } = slice
    if (stamp === null) {
      stamp = { size, modified }
      end = Math.min(end, Math.max(from, size))
      heard.opened(stamp)
    } else if (stamp.size !== size || stamp.modified !== modified) return ended({ changed: true })
    const wanted = Math.min(length, end - at)
    if (bytes.length < wanted) return ended({ changed: true })
    if (bytes.length > 0) heard.bytes(bytes)
    if (at + length >= end) ended({ whole: true })
  }
  const ask = (length: number): void => {
    const at = asked
    asked += length
    flow.went(length)
    const coming = sliceOf(request, target, at, length).then((slice) => {
      flow.came(length)
      link.fit()
      return slice
    })
    // One that fails is heard in its turn, after those asked before it.
    coming.catch(() => undefined)
    turn = turn.then(() => coming).then((slice) => hand(at, length, slice), failed)
  }
  /** No more than the first bytes, until somebody takes any. */
  let early = span.first !== undefined
  const more = (): void => {
    for (;;) {
      if (over || asked >= end) return
      const [window, part] = [flow.window(), partOf(flow.window())]
      const upTo = Math.min(end, early ? limit : taken + window)
      const length = Math.min(part, upTo - asked)
      // Less than a part goes only as the last of what is let go, or of the file.
      if (length <= 0 || (length < part && upTo < end && asked > from)) return
      ask(length)
    }
  }
  const { streams } = link
  // Beside byte streams the channel answers at once; without them only the file itself is asked.
  const asks =
    streams === null
      ? { ask: () => sliceOf(request, target, 0, 1), doubtful: true as const }
      : { ask: () => streams.ping() }
  const flow = link.pace.join({ more, ...asks, step: () => partOf(link.pace.width) })
  const limit = from + Math.min(span.first ?? Infinity, flow.window())
  link.slicing(1)
  more()
  return {
    took: (upTo) => {
      early = false
      taken = Math.max(taken, upTo)
      more()
    },
    reach: () => flow.window(),
    close: () => ended(null),
  }
}

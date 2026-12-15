/**
 * A tab carried from one open window into another: the tab's drag carries its document and work
 * session (`Carry`) and the page it left; the window whose row takes the drop opens the document
 * there and tells the windows, by the one channel the page's windows share (a `BroadcastChannel` of
 * the origin: the app's windows and a browser's tabs alike); the window it came from closes it on
 * that word alone. One owner each: the tab's state is its window's docs store, the move is the
 * receiving window's word. A tab let go where no window took it is torn out (`tear-out.ts`).
 */
import type { Doc } from './docs.ts'
import type { Carry } from './tear-out.ts'
import { carryOf } from './tear-out.ts'

/** This page's name among the windows: what a carried tab says it left. */
export const PAGE: string = `p${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`

const CHANNEL = 'localix-tab-carry'

/** What a window says when it took another window's tab. */
interface Taken {
  readonly from: string
  readonly key: string
}

const readTaken = (data: unknown): Taken | null => {
  if (typeof data !== 'object' || data === null) return null
  const { from, key } = data as Record<string, unknown>
  return typeof from === 'string' && typeof key === 'string' ? { from, key } : null
}

/** The channel, opened once; none where the page has no such channel (a test, an old engine). */
let channel: BroadcastChannel | null | undefined
function channelOf(): BroadcastChannel | null {
  if (channel === undefined)
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL)
  return channel
}

/** What a tab's drag carries to another window: its document, session, and this page. */
export const carriedText = (doc: Doc, session: string): string =>
  JSON.stringify({ doc, session } satisfies Carry)

/** A tab another window's drag brought here, if it is one: its carry, read back. */
export function foreignCarry(tab: {
  readonly from?: string
  readonly carry?: string
}): Carry | null {
  if (tab.from === undefined || tab.from === PAGE) return null
  return carryOf(tab.carry ?? null)
}

/** Tells the window `from` that its tab `key` now lives here, so it closes it. */
export function tellTaken(from: string, key: string): void {
  channelOf()?.postMessage({ from, key } satisfies Taken)
}

/** Runs `close` for each of this page's tabs another window took; answers the stop. */
export function followTaken(close: (key: string) => void): () => void {
  const open = channelOf()
  if (open === null) return () => undefined
  const heard = (event: MessageEvent) => {
    const taken = readTaken(event.data)
    if (taken !== null && taken.from === PAGE) close(taken.key)
  }
  open.addEventListener('message', heard)
  return () => open.removeEventListener('message', heard)
}

/**
 * Whether a tab's drag that ended so was taken by a place outside this page: the system reports
 * an effect other than none only when a drop target accepted it, and a tab carries nothing another
 * program takes, so that place is another window of ours, which closes the tab here by its word.
 */
export const takenElsewhere = (dropEffect: string | undefined): boolean =>
  dropEffect !== undefined && dropEffect !== 'none'

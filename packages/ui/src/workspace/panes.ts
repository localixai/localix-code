/**
 * How the workspace narrows (docs/windows.md "A narrow window"; the widths ported from the former
 * Mac app, branch `archive/old-apps`, `apps/desktop/src/browser/deck_size.rs`, `split.rs`,
 * `strip.rs`), each part giving way only when the next has reached its least:
 *
 * 1. the side narrows with the window to its least, then steps out of the way; the page's one
 *    rail is its host's, whose workspace button then opens the side over the panes
 *    (`side-frame.tsx`);
 * 2. the documents and the chat narrow to their leasts;
 * 3. narrower still, they become one pane with one row of tabs, its documents first and the chat
 *    after them; widened `UNMERGE` past that line, they stand side by side again.
 *
 * The width is the workspace's, not the window's: it fits the pane it is drawn in.
 */
import { useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'

/** The side as it stands, the least it narrows to (what it holds still reads: a session's mark,
 *  a title of some words and its time; a changed file's name beside its counts and letter; the
 *  Sessions, Files and Git tabs on one line), and the widest it is ever. Pulled well past its
 *  least, it hides as its button hides it (`Splitter`'s `collapse`). */
export const SIDE = 300
export const SIDE_MIN = 248
export const SIDE_MAX = 480
/** The chat beside the documents as it stands, its least, and the documents' least beside it (a
 *  row of settings on one line). */
export const CHAT = 440
export const CHAT_LEAST = 320
const DOCS_BESIDE_CHAT = 488
const GAP = 1
/** How far past the merging width the panes stand side by side again. */
const UNMERGE = 24

/** The width the documents need beside the chat; none when there are no documents to merge. */
export const besideChat = (docs: boolean): number | null =>
  docs ? CHAT_LEAST + GAP + DOCS_BESIDE_CHAT : null

/** The widest the side may be in a workspace this wide: half of it, never under its least. */
const sideWidest = (width: number): number => Math.max(SIDE_MIN, Math.min(SIDE_MAX, width / 2))

/** The widest the side may be dragged now: its widest, leaving the panes their least. */
export const sideMost = (width: number, docs: boolean): number =>
  Math.max(SIDE_MIN, Math.min(sideWidest(width), width - (besideChat(docs) ?? CHAT_LEAST)))

export interface Fit {
  /** The side's width beside the panes; none when it does not fit. */
  readonly side: number | null
  /** Whether the documents and the chat are one pane. */
  readonly merged: boolean
}

export function fit(input: {
  readonly width: number
  readonly docs: boolean
  /** Whether they were merged: they part again only `UNMERGE` past the line. */
  readonly merged: boolean
  /** The side's width as the person keeps it. */
  readonly wanted?: number
}): Fit {
  const need = besideChat(input.docs)
  const room = need ?? CHAT_LEAST
  const wanted = Math.min(input.wanted ?? SIDE, sideWidest(input.width))
  const side = input.width - room < SIDE_MIN ? null : Math.min(wanted, input.width - room)
  const merged = need !== null && input.width < need + (input.merged ? UNMERGE : 0)
  return { side, merged }
}

/**
 * The chat's width beside the documents, in panes `room` wide: as the person keeps it (`CHAT`
 * until they drag the divider), never under its least, and never so wide the documents go under
 * theirs. Narrower than both, the panes merge (`fit`), so the least is all it comes to.
 */
export function chatWidth(room: number, wanted?: number): number {
  return Math.max(CHAT_LEAST, Math.min(wanted ?? CHAT, chatWidest(room)))
}

/** The widest the chat may be beside the documents in panes `room` wide. */
export const chatWidest = (room: number): number =>
  Math.max(CHAT_LEAST, room - GAP - DOCS_BESIDE_CHAT)

/** The width of the element `node` holds, read again as it is resized. */
export function useWidth(node: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = node.current
    if (!element) return undefined
    const read = () => setWidth(Math.round(element.getBoundingClientRect().width))
    read()
    const sizes = new ResizeObserver(read)
    sizes.observe(element)
    return () => sizes.disconnect()
  }, [node])
  return width
}

/** The size of the element `node` holds, read again as it is resized; null until measured. */
export function useRoom(
  node: RefObject<HTMLElement | null>,
): { readonly x: 0; readonly y: 0; readonly w: number; readonly h: number } | null {
  const [room, setRoom] = useState<{ x: 0; y: 0; w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const element = node.current
    if (!element) return undefined
    const read = () => {
      const { width, height } = element.getBoundingClientRect()
      const w = Math.round(width)
      const h = Math.round(height)
      setRoom((was) => (was !== null && was.w === w && was.h === h ? was : { x: 0, y: 0, w, h }))
    }
    read()
    const sizes = new ResizeObserver(read)
    sizes.observe(element)
    return () => sizes.disconnect()
  }, [node])
  return room
}

/** `fit` held across renders, so a merged layout parts only past `UNMERGE`. */
export function useFit(width: number | null, docs: boolean, wanted?: number): Fit {
  const [merged, setMerged] = useState(false)
  const now = fit({
    width: width ?? Number.POSITIVE_INFINITY,
    docs,
    merged,
    ...(wanted === undefined ? {} : { wanted }),
  })
  if (width !== null && now.merged !== merged) setMerged(now.merged)
  return now
}

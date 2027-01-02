/**
 * Keeps a transcript at its end while it grows, until the person scrolls away; then a "Jump to
 * latest" shows and the place they read stays put. Older history put on top keeps the reader's
 * line where it was (the distance from the bottom is held across the prepend). Switching back to a
 * session restores the visible anchor row by id when it is still in the DOM, falling back cleanly
 * to the bottom if the session was evicted and truncated. Only a move up lets go of the end: the
 * scroll event of a move to the end can arrive after the next batch of history has made the
 * content taller, or after a tall question has taken the field's place and some of the view, and that is not the person scrolling away. A place the ui itself brings the chat
 * to (Find's match) is said (`stay`), since its scroll may come with rows just drawn, and so may
 * the browser's to what Tab came to. Where the
 * chat gets another width (a phone folded, a side dragged) its words wrap anew: the reader's row
 * stays at the top, at the same share of it. A step the person opens lets go of the end too, and its
 * line stays under the press while it opens (`hold-place.ts`), until they scroll or fold it.
 * What the person sends (`sent`) brings the chat to its end from wherever they were.
 * In a small window an answer is read from its beginning (`start`, its first row), also while the rest of
 * it comes, what was said before it standing above; another answer starts at its own. A move of the
 * person's lets go of that, up or down, and from then on it is a chat like any other.
 */
import type { RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { LruMap } from '../lib/lru.ts'
import type { Held } from './hold-place.ts'
import { followPresses, keepPlace, movedFrom } from './hold-place.ts'

/** Within this many pixels of the end the transcript counts as at the end. */
const PINNED_GAP = 48
/** So much of what was said before an answer is seen over its beginning: there is more above. */
const PEEK = 40
/** Beyond this the jump button shows. */
const AWAY_GAP = 240
/** So long after the hand turned the wheel, drew a finger or pressed a key the chat moves by it, whatever else moves it. */
const BY_HAND_MS = 150
/** What a hand scrolls by. */
const HANDS = ['wheel', 'touchmove', 'keydown'] as const

/** The row at the top of the view: how far it stands from the top (above it, less than 0), and how
 *  tall it was then. */
interface Anchor {
  readonly anchorId: string | null
  readonly offsetFromTop: number
  readonly height: number
}

interface ScrollMemory extends Anchor {
  readonly pinned: boolean
}

const NO_ANCHOR: Anchor = { anchorId: null, offsetFromTop: 0, height: 0 }

/** Remembers each session's scroll position across session switches in a bounded LRU. */
const scrollMemory = new LruMap<string, ScrollMemory>(30)

/** How each scroller followed now is told to keep its place. */
const followed = new WeakMap<Element, () => void>()

/** Keeps `scroller` where it was just brought to, its end followed only if that is the end. */
export const stay = (scroller: Element): void => followed.get(scroller)?.()

/** What a transcript shows now: the id of its first row, and the row it is read from; none, its end,
 *  followed as it grows. */
interface Read {
  readonly firstId: string | undefined
  readonly start: string | undefined
  /** The message this page has sent last (`sent-here.ts`). */
  readonly sent: string | undefined
}

export interface Follow {
  readonly away: boolean
  readonly onScroll: () => void
  readonly jump: () => void
}

function findAnchor(node: HTMLElement): Anchor {
  const viewTop = node.getBoundingClientRect().top
  const rows = node.querySelectorAll<HTMLElement>('[data-row-id]')
  for (const row of rows) {
    const rect = row.getBoundingClientRect()
    if (rect.bottom >= viewTop) {
      const anchorId = row.dataset['rowId']
      if (anchorId) return { anchorId, offsetFromTop: rect.top - viewTop, height: rect.height }
    }
  }
  return NO_ANCHOR
}

function findRowById(node: HTMLElement, id: string): HTMLElement | null {
  const rows = node.querySelectorAll<HTMLElement>('[data-row-id]')
  for (const row of rows) {
    if (row.dataset['rowId'] === id) return row
  }
  return null
}

function restoreAnchor(node: HTMLElement, kept: ScrollMemory): boolean {
  if (!kept.anchorId) return false
  const anchor = findRowById(node, kept.anchorId)
  if (!anchor) return false
  const { top, height } = anchor.getBoundingClientRect()
  // Read past its top, a row wrapped anew is read at the same share of it.
  const read = kept.offsetFromTop < 0 && kept.height > 0 ? height / kept.height : 1
  const delta = top - node.getBoundingClientRect().top - kept.offsetFromTop * read
  node.scrollTop = Math.max(0, node.scrollTop + delta)
  return true
}

interface FollowRefs {
  /** The width the chat was last put right at; 0 before the first. */
  readonly width: RefObject<number>
  readonly pinned: RefObject<boolean>
  readonly fromBottom: RefObject<number>
  readonly lastTop: RefObject<number>
  readonly prevFirst: RefObject<string | undefined>
  /** What the person pressed last and still reads: it stays where it is, before the end. */
  readonly held: RefObject<Held | null>
  /** The row that stays at the top while what is under it fills the view; null, the end is followed. */
  readonly start: RefObject<string | null>
  /** How tall the chat and its view were when its place was read last; 0 before that. */
  readonly tall: RefObject<{ readonly chat: number; readonly view: number }>
  /** When the person's hand may have moved it last. */
  readonly hand: RefObject<number>
}

/** The end, or, where an answer is longer than the view, the beginning of it. */
function toRest(node: HTMLElement, start: string | null): void {
  node.scrollTop = node.scrollHeight
  const row = start === null ? null : findRowById(node, start)
  if (row === null) return
  const above = row.getBoundingClientRect().top - node.getBoundingClientRect().top
  if (above < PEEK) node.scrollTop += above - PEEK
}

function useInitialFollow(input: {
  readonly scroller: RefObject<HTMLElement | null>
  readonly session: string
  readonly start: string | undefined
  readonly refs: FollowRefs
  readonly setAway: (value: boolean) => void
  readonly toEnd: () => void
}): void {
  const { scroller, session, start, refs, setAway, toEnd } = input
  useLayoutEffect(() => {
    const kept = scrollMemory.get(session)
    const node = scroller.current
    refs.start.current = start ?? null
    if (start === undefined && kept && !kept.pinned && node && restoreAnchor(node, kept)) {
      refs.pinned.current = false
      refs.fromBottom.current = node.scrollHeight - node.scrollTop
      refs.lastTop.current = node.scrollTop
      setAway(node.scrollHeight - node.scrollTop - node.clientHeight > AWAY_GAP)
      return
    }
    refs.pinned.current = true
    refs.held.current = null
    refs.fromBottom.current = 0
    setAway(false)
    toEnd()
  }, [session, scroller, start, refs, setAway, toEnd])
}

function usePrependFollow(input: {
  readonly scroller: RefObject<HTMLElement | null>
  readonly firstId: string | undefined
  readonly refs: FollowRefs
  readonly toEnd: () => void
}): void {
  const { scroller, firstId, refs, toEnd } = input
  useLayoutEffect(() => {
    const prev = refs.prevFirst.current
    refs.prevFirst.current = firstId
    const node = scroller.current
    if (!node) return
    if (prev === undefined && firstId !== undefined) {
      if (refs.pinned.current) toEnd()
      else if (refs.fromBottom.current === 0)
        refs.fromBottom.current = node.scrollHeight - node.scrollTop
      return
    }
    if (prev !== undefined && firstId !== undefined && prev !== firstId && !refs.pinned.current) {
      if (refs.fromBottom.current === 0)
        refs.fromBottom.current = node.scrollHeight - node.scrollTop
      node.scrollTop = Math.max(0, node.scrollHeight - refs.fromBottom.current)
      refs.lastTop.current = node.scrollTop
    }
  }, [firstId, scroller, refs, toEnd])
}

function useResizeFollow(input: {
  readonly scroller: RefObject<HTMLElement | null>
  readonly content: RefObject<HTMLElement | null>
  readonly session: string
  readonly refs: FollowRefs
  readonly toEnd: () => void
  readonly settle: (brought: boolean) => void
}): void {
  const { scroller, content, session, refs, toEnd, settle } = input
  useEffect(() => {
    const node = content.current
    const view = scroller.current
    if (!node || !view) return undefined
    refs.width.current = view.clientWidth
    const observer = new ResizeObserver(() => {
      if (view.clientHeight === 0) return
      const kept = view.clientWidth === refs.width.current ? undefined : scrollMemory.get(session)
      refs.width.current = view.clientWidth
      const { current: held } = refs.held
      if (held && keepPlace(view, held)) settle(true)
      else if (refs.pinned.current) toEnd()
      else if (kept && restoreAnchor(view, kept)) refs.lastTop.current = view.scrollTop
      else if (refs.lastTop.current > 0 && view.scrollTop === 0 && refs.fromBottom.current > 0) {
        view.scrollTop = Math.max(0, view.scrollHeight - refs.fromBottom.current)
        refs.lastTop.current = view.scrollTop
      }
      refs.tall.current = { ...refs.tall.current, view: view.clientHeight }
    })
    observer.observe(node)
    observer.observe(view)
    return () => observer.disconnect()
  }, [content, scroller, session, refs, toEnd, settle])
}

/** Hears what brings the chat somewhere else than by scrolling: the ui itself (`stay`), what Tab
 *  comes to, and a press that opens or folds something, whose place is held. */
function useBrought(
  scroller: RefObject<HTMLElement | null>,
  refs: FollowRefs,
  settle: (brought: boolean) => void,
): void {
  useEffect(() => {
    const node = scroller.current
    if (!node) return undefined
    followed.set(node, () => {
      refs.held.current = null
      settle(true)
    })
    const stop = followPresses(
      node,
      (press) => {
        refs.held.current = press
      },
      (press) => {
        if (refs.held.current === press) refs.held.current = null
        settle(true)
      },
    )
    // The browser scrolls to what takes the focus as it gives it; read once that is done.
    let frame = 0
    const focused = () => {
      const from = refs.lastTop.current
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (node.scrollTop < from) settle(true)
      })
    }
    node.addEventListener('focusin', focused)
    const moved = () => {
      refs.hand.current = performance.now()
    }
    for (const way of HANDS) node.addEventListener(way, moved, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      node.removeEventListener('focusin', focused)
      for (const way of HANDS) node.removeEventListener(way, moved)
      stop()
      followed.delete(node)
    }
  }, [scroller, refs, settle])
}

/** Whether what has moved the chat lets go of where it rests: the ui itself, or the person, by a move up from
 *  the end, or any away from the beginning of an answer, which is left for good. */
function letsGo(
  node: HTMLElement,
  { start, lastTop }: FollowRefs,
  { brought, reflowed }: { readonly brought: boolean; readonly reflowed: boolean },
): boolean {
  const by = reflowed ? 0 : node.scrollTop - lastTop.current
  const leaves = start.current !== null && (brought || Math.abs(by) > 1)
  if (leaves) start.current = null
  return brought || leaves || by < 0
}

/** Whether the chat has a size to read its place by: not in a hidden pane, nor before its first. */
const drawn = (node: HTMLElement): boolean => node.clientHeight > 0 && node.scrollHeight > 0

export function useFollow(
  scroller: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
  session: string,
  read: Read,
): Follow {
  const { firstId, start, sent } = read
  const width = useRef(0)
  const pinned = useRef(true)
  const fromBottom = useRef(0)
  const lastTop = useRef(0)
  const prevFirst = useRef(firstId)
  const held = useRef<Held | null>(null)
  const from = useRef<string | null>(null)
  const tall = useRef({ chat: 0, view: 0 })
  const hand = useRef(Number.NEGATIVE_INFINITY)
  const [away, setAway] = useState(false)

  const toEnd = useCallback(() => {
    const node = scroller.current
    if (!node) return
    toRest(node, from.current)
    lastTop.current = node.scrollTop
  }, [scroller])

  const all = { width, pinned, fromBottom, lastTop, prevFirst, held, start: from, tall, hand }
  const refs = useRef<FollowRefs>(all).current

  // `brought`: the ui put the chat where it stands, whatever its height did meanwhile.
  const settle = useCallback(
    (brought: boolean) => {
      const node = scroller.current
      if (!node || !drawn(node)) return
      // Laid out at another width and not put right yet: the row at the top is not the person's.
      if (width.current !== 0 && node.clientWidth !== width.current) return
      const gap = node.scrollHeight - node.scrollTop - node.clientHeight
      // A scroll the layout's own change made (rows replaced on reopen, a shorter chat or a taller view
      // clamping the scroll) is not the person moving up: only a move at unchanged heights lets go, or one of
      // their own hand as the view changes.
      const { chat, view } = tall.current
      const isResized = node.clientHeight !== view && performance.now() - hand.current > BY_HAND_MS
      const reflowed = chat !== 0 && (node.scrollHeight !== chat || isResized)
      tall.current = { chat: node.scrollHeight, view: node.clientHeight }
      if (!reflowed && movedFrom(node, held.current)) held.current = null
      const lets = letsGo(node, refs, { brought, reflowed })
      lastTop.current = node.scrollTop
      const nextPinned = held.current === null && (gap < PINNED_GAP || (pinned.current && !lets))
      pinned.current = nextPinned
      fromBottom.current = node.scrollHeight - node.scrollTop
      scrollMemory.set(session, {
        pinned: nextPinned,
        ...(nextPinned ? NO_ANCHOR : findAnchor(node)),
      })
      setAway(!nextPinned && gap > AWAY_GAP)
    },
    [scroller, session, refs],
  )
  const onScroll = useCallback(() => settle(false), [settle])
  useBrought(scroller, refs, settle)

  useInitialFollow({ scroller, session, start, refs, setAway, toEnd })
  usePrependFollow({ scroller, firstId, refs, toEnd })
  useResizeFollow({ scroller, content, session, refs, toEnd, settle })

  /** The end is followed from now on, whatever was held or read. */
  const follows = useCallback(() => {
    pinned.current = true
    held.current = null
    from.current = null
    fromBottom.current = 0
    scrollMemory.set(session, { pinned: true, ...NO_ANCHOR })
    setAway(false)
  }, [session])
  const jump = useCallback(() => {
    const node = scroller.current
    if (!node) return
    follows()
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' })
  }, [scroller, follows])
  const told = useRef(sent)
  useLayoutEffect(() => {
    if (sent === undefined || sent === told.current) return
    told.current = sent
    follows()
    toEnd()
  }, [sent, follows, toEnd])

  return { away, onScroll, jump }
}

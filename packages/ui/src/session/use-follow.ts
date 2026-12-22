/**
 * Keeps a transcript at its end while it grows, until the person scrolls away; then a "Jump to
 * latest" shows and the place they read stays put. Older history put on top keeps the reader's
 * line where it was (the distance from the bottom is held across the prepend). Switching back to a
 * session restores the visible anchor row by id when it is still in the DOM, falling back cleanly
 * to the bottom if the session was evicted and truncated. Only a move up lets go of the end: the
 * scroll event of a move to the end can arrive after the next batch of history has made the
 * content taller, and that is not the person scrolling away.
 */
import type { RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { LruMap } from '../lib/lru.ts'

/** Within this many pixels of the end the transcript counts as at the end. */
const PINNED_GAP = 48
/** Beyond this the jump button shows. */
const AWAY_GAP = 240

interface ScrollMemory {
  readonly pinned: boolean
  readonly anchorId: string | null
  readonly offsetFromTop: number
}

/** Remembers each session's scroll position across session switches in a bounded LRU. */
const scrollMemory = new LruMap<string, ScrollMemory>(30)

export interface Follow {
  readonly away: boolean
  readonly onScroll: () => void
  readonly jump: () => void
}

function findAnchor(
  node: HTMLElement,
): { readonly anchorId: string; readonly offsetFromTop: number } | null {
  const viewTop = node.getBoundingClientRect().top
  const rows = node.querySelectorAll<HTMLElement>('[data-row-id]')
  for (const row of rows) {
    const rect = row.getBoundingClientRect()
    if (rect.bottom >= viewTop) {
      const anchorId = row.dataset['rowId']
      if (anchorId) return { anchorId, offsetFromTop: rect.top - viewTop }
    }
  }
  return null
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
  const delta =
    anchor.getBoundingClientRect().top - node.getBoundingClientRect().top - kept.offsetFromTop
  node.scrollTop = Math.max(0, node.scrollTop + delta)
  return true
}

interface FollowRefs {
  readonly pinned: RefObject<boolean>
  readonly fromBottom: RefObject<number>
  readonly lastTop: RefObject<number>
  readonly prevFirst: RefObject<string | undefined>
}

function useInitialFollow(input: {
  readonly scroller: RefObject<HTMLElement | null>
  readonly session: string
  readonly refs: FollowRefs
  readonly setAway: (value: boolean) => void
  readonly toEnd: () => void
}): void {
  const { scroller, session, refs, setAway, toEnd } = input
  useLayoutEffect(() => {
    const kept = scrollMemory.get(session)
    const node = scroller.current
    if (kept && !kept.pinned && node && restoreAnchor(node, kept)) {
      refs.pinned.current = false
      refs.fromBottom.current = node.scrollHeight - node.scrollTop
      refs.lastTop.current = node.scrollTop
      setAway(node.scrollHeight - node.scrollTop - node.clientHeight > AWAY_GAP)
      return
    }
    refs.pinned.current = true
    refs.fromBottom.current = 0
    setAway(false)
    toEnd()
  }, [session, scroller, refs, setAway, toEnd])
}

function usePrependFollow(
  scroller: RefObject<HTMLElement | null>,
  firstId: string | undefined,
  refs: FollowRefs,
  toEnd: () => void,
): void {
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

function useResizeFollow(
  scroller: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
  refs: FollowRefs,
  toEnd: () => void,
): void {
  useEffect(() => {
    const node = content.current
    const view = scroller.current
    if (!node || !view) return undefined
    const observer = new ResizeObserver(() => {
      if (view.clientHeight === 0) return
      if (refs.pinned.current) toEnd()
      else if (refs.lastTop.current > 0 && view.scrollTop === 0 && refs.fromBottom.current > 0) {
        view.scrollTop = Math.max(0, view.scrollHeight - refs.fromBottom.current)
        refs.lastTop.current = view.scrollTop
      }
    })
    observer.observe(node)
    observer.observe(view)
    return () => observer.disconnect()
  }, [content, scroller, refs, toEnd])
}

export function useFollow(
  scroller: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
  session: string,
  firstId: string | undefined,
): Follow {
  const pinned = useRef(true)
  const fromBottom = useRef(0)
  const lastTop = useRef(0)
  const prevFirst = useRef(firstId)
  const [away, setAway] = useState(false)

  const toEnd = useCallback(() => {
    const node = scroller.current
    if (!node) return
    node.scrollTop = node.scrollHeight
    lastTop.current = node.scrollTop
  }, [scroller])

  const refs = useRef<FollowRefs>({ pinned, fromBottom, lastTop, prevFirst }).current

  const lastHeight = useRef(0)
  const onScroll = useCallback(() => {
    const node = scroller.current
    if (!node || node.clientHeight === 0 || node.scrollHeight === 0) return
    const gap = node.scrollHeight - node.scrollTop - node.clientHeight
    // A scroll the content's own change made (rows replaced on reopen, a shorter chat clamping
    // the scroll) is not the person moving up: only a move at an unchanged height lets go.
    const reflowed = lastHeight.current !== 0 && node.scrollHeight !== lastHeight.current
    lastHeight.current = node.scrollHeight
    const up = !reflowed && node.scrollTop < lastTop.current
    lastTop.current = node.scrollTop
    const nextPinned = gap < PINNED_GAP || (pinned.current && !up)
    pinned.current = nextPinned
    fromBottom.current = node.scrollHeight - node.scrollTop
    const anchor = nextPinned ? null : findAnchor(node)
    scrollMemory.set(session, {
      pinned: nextPinned,
      anchorId: anchor?.anchorId ?? null,
      offsetFromTop: anchor?.offsetFromTop ?? 0,
    })
    setAway(!nextPinned && gap > AWAY_GAP)
  }, [scroller, session])

  useInitialFollow({ scroller, session, refs, setAway, toEnd })
  usePrependFollow(scroller, firstId, refs, toEnd)
  useResizeFollow(scroller, content, refs, toEnd)

  const jump = useCallback(() => {
    const node = scroller.current
    if (!node) return
    pinned.current = true
    fromBottom.current = 0
    scrollMemory.set(session, { pinned: true, anchorId: null, offsetFromTop: 0 })
    setAway(false)
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' })
  }, [scroller, session])

  return { away, onScroll, jump }
}

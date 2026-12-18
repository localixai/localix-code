/**
 * Keeps a transcript at its end while it grows, until the person scrolls away; then a "Jump to
 * latest" shows and the place they read stays put. Older history put on top keeps the reader's
 * line where it was (the distance from the bottom is held across the prepend). Switching session
 * starts at the end again. The end is kept when the content grows and when the view shrinks.
 * Only a move up lets go of the end: the scroll event of a move to the end can arrive after the
 * next batch of history has made the content taller, and that is not the person scrolling away.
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
  readonly scrollTop: number
  readonly fromBottom: number
}

/** Remembers each session's scroll position across session switches in a bounded LRU. */
const scrollMemory = new LruMap<string, ScrollMemory>(30)

export interface Follow {
  readonly away: boolean
  readonly onScroll: () => void
  readonly jump: () => void
}

function applyKeptScroll(node: HTMLElement, kept: ScrollMemory): boolean {
  node.scrollTop = kept.scrollTop
  return node.scrollHeight - node.scrollTop - node.clientHeight > AWAY_GAP
}

export function useFollow(
  scroller: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
  session: string,
  firstId: string | undefined,
): Follow {
  const pinned = useRef(true)
  const fromBottom = useRef(0)
  /** Where the scroller stood at the last scroll seen, to tell a move up from content growing. */
  const lastTop = useRef(0)
  const [away, setAway] = useState(false)

  const toEnd = useCallback(() => {
    const node = scroller.current
    if (!node) return
    node.scrollTop = node.scrollHeight
    lastTop.current = node.scrollTop
  }, [scroller])

  const onScroll = useCallback(() => {
    const node = scroller.current
    if (!node || node.clientHeight === 0 || node.scrollHeight === 0) return
    const gap = node.scrollHeight - node.scrollTop - node.clientHeight
    const up = node.scrollTop < lastTop.current
    lastTop.current = node.scrollTop
    pinned.current = gap < PINNED_GAP || (pinned.current && !up)
    fromBottom.current = node.scrollHeight - node.scrollTop
    scrollMemory.set(session, {
      pinned: pinned.current,
      scrollTop: node.scrollTop,
      fromBottom: fromBottom.current,
    })
    setAway(!pinned.current && gap > AWAY_GAP)
  }, [scroller, session])

  useLayoutEffect(() => {
    const kept = scrollMemory.get(session)
    const node = scroller.current
    if (kept && !kept.pinned && node) {
      pinned.current = false
      fromBottom.current = kept.fromBottom
      setAway(applyKeptScroll(node, kept))
      lastTop.current = node.scrollTop
      return
    }
    pinned.current = true
    fromBottom.current = 0
    setAway(false)
    toEnd()
  }, [session, scroller, toEnd])

  // Older items came in on top: keep the same distance from the bottom.
  useLayoutEffect(() => {
    const node = scroller.current
    if (!node || pinned.current || fromBottom.current === 0) return
    node.scrollTop = node.scrollHeight - fromBottom.current
    lastTop.current = node.scrollTop
  }, [firstId, scroller])

  // The content growing (a reply streaming) or the view shrinking (the composer growing a line,
  // a strip opening) both keep a pinned transcript at its end.
  useEffect(() => {
    const node = content.current
    const view = scroller.current
    if (!node || !view) return undefined
    const observer = new ResizeObserver(() => {
      if (view.clientHeight === 0) return
      if (pinned.current) toEnd()
      else if (lastTop.current > 0 && view.scrollTop === 0 && fromBottom.current > 0) {
        view.scrollTop = Math.max(0, view.scrollHeight - fromBottom.current)
        lastTop.current = view.scrollTop
      }
    })
    observer.observe(node)
    observer.observe(view)
    return () => observer.disconnect()
  }, [content, scroller, toEnd])

  const jump = useCallback(() => {
    const node = scroller.current
    if (!node) return
    pinned.current = true
    fromBottom.current = 0
    scrollMemory.set(session, { pinned: true, scrollTop: node.scrollHeight, fromBottom: 0 })
    setAway(false)
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' })
  }, [scroller, session])

  return { away, onScroll, jump }
}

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

/** Within this many pixels of the end the transcript counts as at the end. */
const PINNED_GAP = 48
/** Beyond this the jump button shows. */
const AWAY_GAP = 240

export interface Follow {
  readonly away: boolean
  readonly onScroll: () => void
  readonly jump: () => void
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
    if (!node) return
    const gap = node.scrollHeight - node.scrollTop - node.clientHeight
    const up = node.scrollTop < lastTop.current
    lastTop.current = node.scrollTop
    pinned.current = gap < PINNED_GAP || (pinned.current && !up)
    fromBottom.current = node.scrollHeight - node.scrollTop
    setAway(!pinned.current && gap > AWAY_GAP)
  }, [scroller])

  useLayoutEffect(() => {
    pinned.current = true
    setAway(false)
    toEnd()
  }, [session, toEnd])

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
      if (pinned.current) toEnd()
    })
    observer.observe(node)
    observer.observe(view)
    return () => observer.disconnect()
  }, [content, scroller, toEnd])

  const jump = useCallback(() => {
    const node = scroller.current
    if (!node) return
    pinned.current = true
    setAway(false)
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' })
  }, [scroller])

  return { away, onScroll, jump }
}

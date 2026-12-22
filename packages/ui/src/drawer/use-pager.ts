/**
 * The finger and the row of pages (`lib/pager.ts` decides, this reads the touch and moves): the
 * pages move by `transform` alone, each its own, and only while they move, one to one under a finger once a touch is fixed
 * sideways and the row has a page that way, and glides to its page as the finger lets go or a tab
 * is pressed. The browser keeps only the lists' own scroll up and down (`touch-action: pan-y` on
 * the row), so nothing of its own snaps the row: a page asked for (the drawer opened on its last
 * page) is there at once, with no slide through the pages between. A part inside a page that
 * scrolls sideways itself keeps its swipe while it can move that way; a touch from the screen's
 * edges is the system's Back, never the row's. `onMove` hears where the row stands, in pages, and
 * how long it glides there, so the line under the tabs moves with it.
 */
import type { RefObject } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { gestureEdges, inLeftEdge, inRightEdge } from '../lib/edges.ts'
import {
  glideMs,
  lifted,
  SETTLE_EASE,
  track as tracked,
  velocity,
  type Sample,
} from '../lib/fling.ts'
import {
  axisOf,
  offsetAt,
  pageAfter,
  pagerTakes,
  pagesAt,
  pagesDrawn,
  takenAt,
} from '../lib/pager.ts'
import { keepFromSheet } from '../lib/sheet-owner.ts'
import { moreToTheRight, scrollsSideways } from '../lib/swipe.ts'

/**
 * Lays the pages out for the row standing `at` pages along: the pages from `lo` to `hi` each moved
 * to its place (gliding `ms`), the rest hidden. At `rest` (on one page, no glide) no page keeps a
 * transform at all, so nothing of the row is a layer of its own: a phone's web view paints the
 * page shown as it paints any other, and never shows a turned-to page black or another's stale
 * pixels in its place, after a pause in the background least of all.
 */
function lay(
  track: HTMLElement,
  at: number,
  span: { lo: number; hi: number },
  move: { readonly ms: number; readonly rest: boolean },
): void {
  Array.from(track.children).forEach((child, page) => {
    if (!(child instanceof HTMLElement)) return
    const away = page < span.lo || page > span.hi
    child.toggleAttribute('data-away', away)
    if (away || move.rest) {
      child.style.removeProperty('transition')
      child.style.removeProperty('transform')
      return
    }
    child.style.transition = move.ms > 0 ? `transform ${move.ms}ms ${SETTLE_EASE}` : 'none'
    child.style.transform = `translate3d(${(page - at) * 100}%, 0, 0)`
  })
}

const STILL = { ms: 0, rest: false } as const
const REST = { ms: 0, rest: true } as const

const reduced = (): boolean =>
  globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** A part between the finger and the row that scrolls sideways itself and can still move `dx`'s way. */
function innerClaims(target: EventTarget | null, row: Element, dx: number): boolean {
  for (
    let at = target instanceof Element ? target : null;
    at && at !== row;
    at = at.parentElement
  ) {
    if (!scrollsSideways(at)) continue
    if (dx < 0 ? moreToTheRight(at) : at.scrollLeft > 0) return true
  }
  return false
}

interface Touch {
  readonly from: { x: number; y: number }
  readonly target: EventTarget | null
  /** Null while the axis is open; true once the row has it, false once it is someone else's. */
  owned: boolean | null
  moved: number
  samples: Sample[]
  frame: number
}

type Spot = { readonly offset: number } | { readonly page: number }

interface Hands {
  place: (spot: Spot, ms: number) => void
  land: (next: number, ms: number) => void
}

/** Fixes whose the touch is by the finger's place now; whether it is the row's. */
function claim(
  touch: Touch,
  finger: globalThis.Touch,
  row: Element,
  { index, count }: { readonly index: number; readonly count: number },
): boolean {
  const dx = finger.clientX - touch.from.x
  const axis = axisOf(dx, finger.clientY - touch.from.y)
  if (axis === null) return false
  touch.owned = axis === 'x' && pagerTakes(index, count, dx) && !innerClaims(touch.target, row, dx)
  if (touch.owned) touch.from.x = takenAt(touch.from.x, finger.clientX)
  return touch.owned
}

/** Reads one finger at a time on the row and moves the track under it; gives back the unlisten. */
function listen(
  element: HTMLElement,
  live: RefObject<{ index: number; count: number }>,
  hands: RefObject<Hands>,
): () => void {
  let touch: Touch | null = null
  const begin = (event: TouchEvent) => {
    const finger = event.touches[0]
    const edges = gestureEdges()
    const fromEdge =
      finger !== undefined &&
      (inLeftEdge(finger.clientX, edges) || inRightEdge(finger.clientX, edges))
    touch =
      event.touches.length === 1 && finger && !fromEdge
        ? {
            from: { x: finger.clientX, y: finger.clientY },
            target: event.target,
            owned: null,
            moved: 0,
            samples: [{ at: event.timeStamp, x: finger.clientX }],
            frame: 0,
          }
        : null
  }
  const move = (event: TouchEvent) => {
    const finger = event.touches[0]
    if (!touch || !finger || touch.owned === false) return
    if (touch.owned === null) {
      if (!claim(touch, finger, element, live.current)) return
    }
    if (event.cancelable) event.preventDefault()
    touch.moved = finger.clientX - touch.from.x
    touch.samples = tracked(touch.samples, { at: event.timeStamp, x: finger.clientX })
    const held = touch
    cancelAnimationFrame(held.frame)
    held.frame = requestAnimationFrame(() => {
      const { index: at, count: pages } = live.current
      hands.current.place({ offset: offsetAt(at, pages, held.moved, element.clientWidth) }, 0)
    })
  }
  const end = (cancelled: boolean) => (event: TouchEvent) => {
    const done = touch
    touch = null
    const lift = cancelled ? undefined : event.changedTouches[0]
    if (done && lift && (done.owned ?? claim(done, lift, element, live.current))) {
      done.moved = lift.clientX - done.from.x
      done.samples = lifted(done.samples, { at: event.timeStamp, x: lift.clientX })
    }
    if (!done?.owned) return
    cancelAnimationFrame(done.frame)
    const { index: at, count: pages } = live.current
    const speed = cancelled ? 0 : velocity(done.samples)
    const width = element.clientWidth
    const next = cancelled
      ? at
      : pageAfter({ index: at, count: pages, moved: done.moved, speed, width })
    const left = Math.abs(-next * width - offsetAt(at, pages, done.moved, width))
    hands.current.land(next, glideMs(left, speed, reduced()))
  }
  const lift = end(false)
  const cancel = end(true)
  element.addEventListener('touchstart', begin, { passive: true })
  element.addEventListener('touchmove', move, { passive: false })
  element.addEventListener('touchend', lift, { passive: true })
  element.addEventListener('touchcancel', cancel, { passive: true })
  const free = keepFromSheet(element, () => touch !== null && touch.owned !== false)
  return () => {
    free()
    element.removeEventListener('touchstart', begin)
    element.removeEventListener('touchmove', move)
    element.removeEventListener('touchend', lift)
    element.removeEventListener('touchcancel', cancel)
  }
}

export interface Pager {
  readonly row: RefObject<HTMLDivElement | null>
  readonly track: RefObject<HTMLDivElement | null>
  /** The page shown, and the one a pressed tab or a let-go finger is gliding to. */
  readonly index: number
  /** Goes to `index`: a glide of a page's time, or at once (`now`). */
  readonly go: (index: number, now?: boolean) => void
}

export function usePager(
  count: number,
  first: number,
  onMove: (pages: number, ms: number) => void,
): Pager {
  const row = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(first)
  // `at` is where the row stands, in pages, as last placed; `turn` counts the moves, so a glide's
  // end lays the row at rest only when no move came after it.
  const live = useRef({ index: first, count, onMove, at: first, turn: 0 })
  live.current.count = count
  live.current.onMove = onMove
  /**
   * Puts the row at `offset` pixels (a finger's) or on page `page`, gliding `ms`: under a finger
   * the pages on both sides are laid out already, so neither is painted late; a glide lays out the
   * pages it passes over, from where the row stands, and once it is over the page it came to is
   * left alone and at rest (`lay`).
   */
  const place = (spot: Spot, ms: number) => {
    const moving = track.current
    if (!moving) return
    const width = row.current?.clientWidth ?? 1
    const to = 'offset' in spot ? pagesAt(spot.offset, width) : spot.page
    const { count: pages, at } = live.current
    const turn = ++live.current.turn
    live.current.at = to
    live.current.onMove(to, ms)
    if ('offset' in spot) return lay(moving, to, pagesDrawn(to - 1, to + 1, pages), STILL)
    if (ms === 0) return lay(moving, to, pagesDrawn(to, to, pages), REST)
    const span = pagesDrawn(at, to, pages)
    lay(moving, at, span, STILL)
    // The pages stand where the row is before they glide, not where they rested.
    void moving.getBoundingClientRect()
    lay(moving, to, span, { ms, rest: false })
    setTimeout(() => {
      if (live.current.turn === turn) lay(moving, to, pagesDrawn(to, to, pages), REST)
    }, ms)
  }
  const go = (next: number, now = false) => {
    const page = Math.min(Math.max(next, 0), Math.max(live.current.count - 1, 0))
    const width = row.current?.clientWidth ?? 0
    const distance = Math.abs(page - live.current.index) * width
    live.current.index = page
    setIndex(page)
    place({ page }, now ? 0 : glideMs(distance, 0, reduced()))
  }
  // Stands on its page as it is first drawn and whenever the pages change, with no glide.
  useLayoutEffect(() => {
    if (live.current.index > count - 1) go(count - 1, true)
    else place({ page: live.current.index }, 0)
  }, [count])
  const hands = useRef<Hands>({ place, land: () => undefined })
  hands.current.place = place
  hands.current.land = (next, ms) => {
    live.current.index = next
    setIndex(next)
    place({ page: next }, ms)
  }
  useEffect(() => {
    const element = row.current
    return element ? listen(element, live, hands) : undefined
  }, [])
  return { row, track, index, go }
}

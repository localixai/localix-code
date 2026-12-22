/**
 * A swipe to the right across a phone's page over the chat is the page's Back (`lib/page-back.ts`
 * says what moves and how far): the page follows the finger, what Back leads to shows from under
 * it, and let go it either goes back, gliding out first, or returns. The touch is read for a few
 * pixels before it is the page's; up and down stays the page's own scroll, a part that scrolls
 * sideways or takes words keeps its touch, and the screen's edges are the system's Back, which
 * moves the page its own way (`back-follow.ts`).
 */
import { useEffect, useRef } from 'react'

import { gestureEdges, inLeftEdge, inRightEdge } from '../lib/edges.ts'
import { glideMs, lifted, SETTLE_EASE, track, velocity, type Sample } from '../lib/fling.ts'
import type { PageParts, Under } from '../lib/page-back.ts'
import { pageGoesBack, pageParts, pageShift, pageUnderNow } from '../lib/page-back.ts'
import { axisOf, takenAt } from '../lib/pager.ts'
import { swipeable } from '../lib/swipe.ts'

interface Swipe {
  readonly from: { x: number; readonly y: number }
  owned: boolean | null
  parts: PageParts | null
  under: Under
  moved: number
  samples: Sample[]
}

const reduced = (): boolean =>
  globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Puts the page `by` pixels to the right, gliding `ms`; its list beneath shown while it moves. */
function place(parts: PageParts, by: number, ms: number): void {
  parts.moving.style.transition = ms > 0 ? `transform ${ms}ms ${SETTLE_EASE}` : 'none'
  parts.moving.style.transform = `translate3d(${by}px, 0, 0)`
  parts.peek?.toggleAttribute('data-peek', true)
}

/** Gives the page back its own styles once it is where it rests. */
function restore(parts: PageParts): void {
  parts.moving.style.removeProperty('transition')
  parts.moving.style.removeProperty('transform')
  parts.peek?.removeAttribute('data-peek')
}

/** Whether a finger down at `x` on `target` may become the page's swipe. */
function startsHere(target: EventTarget | null, x: number): boolean {
  if (!(target instanceof Element) || target.closest('.lx-layer-main') === null) return false
  const edges = gestureEdges()
  return !inLeftEdge(x, edges) && !inRightEdge(x, edges) && swipeable(target)
}

/** Fixes whose the touch is by the finger's place now; whether it is the page's. */
function claim(swipe: Swipe, finger: Touch): boolean {
  const dx = finger.clientX - swipe.from.x
  const axis = axisOf(dx, finger.clientY - swipe.from.y)
  if (axis === null) return false
  swipe.under = pageUnderNow()
  swipe.parts = axis === 'x' && dx > 0 ? pageParts(document, swipe.under) : null
  swipe.owned = swipe.parts !== null
  if (swipe.owned) swipe.from.x = takenAt(swipe.from.x, finger.clientX)
  return swipe.owned
}

/** While `back` is set (a page stands over the chat), a swipe to the right across it runs it. */
export function usePageSwipe(back: (() => void) | null): void {
  const latest = useRef(back)
  latest.current = back
  const on = back !== null
  useEffect(() => {
    if (!on) return undefined
    let swipe: Swipe | null = null
    const begin = (event: TouchEvent) => {
      const finger = event.touches[0]
      swipe =
        event.touches.length === 1 && finger && startsHere(event.target, finger.clientX)
          ? {
              from: { x: finger.clientX, y: finger.clientY },
              owned: null,
              parts: null,
              under: 'chat',
              moved: 0,
              samples: [{ at: event.timeStamp, x: finger.clientX }],
            }
          : null
    }
    const move = (event: TouchEvent) => {
      const finger = event.touches[0]
      if (!swipe || !finger || swipe.owned === false) return
      if (swipe.owned === null) {
        if (!claim(swipe, finger)) return
      }
      if (event.cancelable) event.preventDefault()
      swipe.moved = finger.clientX - swipe.from.x
      swipe.samples = track(swipe.samples, { at: event.timeStamp, x: finger.clientX })
      if (swipe.parts) place(swipe.parts, pageShift(swipe.moved, innerWidth, swipe.under), 0)
    }
    const end = (cancelled: boolean) => (event: TouchEvent) => {
      const done = swipe
      swipe = null
      const lift = cancelled ? undefined : event.changedTouches[0]
      if (done && lift && (done.owned ?? claim(done, lift))) {
        done.moved = lift.clientX - done.from.x
        done.samples = lifted(done.samples, { at: event.timeStamp, x: lift.clientX })
      }
      if (!done?.owned || !done.parts) return
      const parts = done.parts
      const speed = cancelled ? 0 : velocity(done.samples)
      const width = innerWidth
      const goes = !cancelled && pageGoesBack(done.moved, speed, width)
      const from = pageShift(done.moved, width, done.under)
      const to = goes ? (done.under === 'page' ? from : width) : 0
      const ms = to === from ? 0 : glideMs(to - from, speed, reduced())
      place(parts, to, ms)
      // Back runs once the glide is over: the page Back took away is gone by then, and one that
      // stays (a section's own page, or a page let go short) is given its own styles back.
      setTimeout(() => {
        if (goes) latest.current?.()
        requestAnimationFrame(() => restore(parts))
      }, ms)
    }
    const lift = end(false)
    const cancel = end(true)
    document.addEventListener('touchstart', begin, { passive: true })
    document.addEventListener('touchmove', move, { passive: false })
    document.addEventListener('touchend', lift, { passive: true })
    document.addEventListener('touchcancel', cancel, { passive: true })
    return () => {
      document.removeEventListener('touchstart', begin)
      document.removeEventListener('touchmove', move)
      document.removeEventListener('touchend', lift)
      document.removeEventListener('touchcancel', cancel)
    }
  }, [on])
}

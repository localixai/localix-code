/**
 * A swipe to the right across a phone's page over the chat is the page's Back (`lib/page-back.ts`
 * says what moves and how far; `lib/side-swipe.ts` reads the finger): the page follows the finger,
 * what Back leads to shows from under it, and let go it either goes back, gliding out first, or
 * returns. The system's own Back moves the page its own way (`back-follow.ts`).
 */
import { useEffect, useRef } from 'react'

import { glideMs, SETTLE_EASE } from '../lib/fling.ts'
import type { PageParts, Under } from '../lib/page-back.ts'
import { pageGoesBack, pageParts, pageShift, pageUnderNow } from '../lib/page-back.ts'
import { watchSideSwipe } from '../lib/side-swipe.ts'
import { swipeable } from '../lib/swipe.ts'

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

const onPage = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('.lx-layer-main') !== null && swipeable(target)

/** While `back` is set (a page stands over the chat), a swipe to the right across it runs it. */
export function usePageSwipe(back: (() => void) | null): void {
  const latest = useRef(back)
  latest.current = back
  const on = back !== null
  useEffect(() => {
    if (!on) return undefined
    let parts: PageParts | null = null
    let under: Under = 'chat'
    return watchSideSwipe(document, {
      on: onPage,
      take() {
        under = pageUnderNow()
        parts = pageParts(document, under)
        return parts !== null
      },
      move(moved) {
        if (parts) place(parts, pageShift(moved, innerWidth, under), 0)
      },
      end(moved, speed, lost) {
        const held = parts
        if (held === null) return
        const width = innerWidth
        const goes = !lost && pageGoesBack(moved, speed, width)
        const from = pageShift(moved, width, under)
        const to = goes ? (under === 'page' ? from : width) : 0
        const ms = to === from ? 0 : glideMs(to - from, speed, reduced())
        place(held, to, ms)
        // Back runs once the glide is over: the page Back took away is gone by then, and one that
        // stays (a section's own page, or a page let go short) is given its own styles back.
        setTimeout(() => {
          if (goes) latest.current?.()
          requestAnimationFrame(() => restore(held))
        }, ms)
      },
    })
  }, [on])
}

/**
 * Opening the drawer with a swipe, as a phone's chat apps have it: a swipe to the right across the
 * chat pulls it out under the finger. Not from the screen's very edge, which belongs to the
 * system's Back gesture, and not on what scrolls sideways itself (a block of code, a row of chips)
 * or takes typing. A finger is read for a few pixels before the swipe is decided: mostly sideways
 * and to the right is the drawer's, anything else the page's. Where it settles as the finger lets
 * go is `fling.ts`'s; closing is the drawer's own drag (`drawer-gesture.ts`).
 */

export interface Point {
  readonly x: number
  readonly y: number
}

/** The strip at the left edge the system keeps for Back, in pixels. */
export const SYSTEM_EDGE = 28
/** How far a finger moves before the swipe is decided: a tap's wobble is no swipe. */
export const DECIDE = 10

/**
 * What a finger's path from `start` to `now` is: the drawer's swipe, the page's (a scroll, a
 * swipe the other way, one from the system's edge), or not decided yet.
 */
export function swipeOf(start: Point, now: Point): 'drawer' | 'page' | null {
  const dx = now.x - start.x
  const dy = now.y - start.y
  if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE) return null
  return start.x > SYSTEM_EDGE && dx > 0 && dx >= 1.5 * Math.abs(dy) ? 'drawer' : 'page'
}

/** Whether a swipe that starts on `target` is the page's, not the element's own. */
export function swipeable(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, [contenteditable], [data-vaul-no-drag], [role="dialog"]'))
    return false
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element.scrollWidth > element.clientWidth) {
      const overflow = getComputedStyle(element).overflowX
      if (overflow === 'auto' || overflow === 'scroll') return false
    }
  }
  return true
}

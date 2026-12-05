/**
 * Opening the drawer with a swipe, as a phone's chat apps have it: a swipe to the right across the
 * chat opens it. Not from the screen's very edge, which belongs to the system's Back gesture,
 * and not on what scrolls sideways itself (a block of code, a row of chips) or takes typing. A
 * swipe is mostly sideways and long enough to be meant; a scroll, or a short slip, is none.
 * Closing is the drawer's own drag (`sheet-gesture.ts`).
 */

export interface Point {
  readonly x: number
  readonly y: number
}

/** The strip at the left edge the system keeps for Back, in pixels. */
export const SYSTEM_EDGE = 28
/** How far a finger must travel sideways for a swipe. */
export const TRAVEL = 56

/** Whether a finger's path from `start` to `end` opens the drawer. */
export function opensDrawer(start: Point, end: Point): boolean {
  const dx = end.x - start.x
  const dy = end.y - start.y
  return start.x > SYSTEM_EDGE && dx >= TRAVEL && dx >= 1.5 * Math.abs(dy)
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

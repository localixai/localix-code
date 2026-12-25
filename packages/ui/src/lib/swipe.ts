/**
 * Opening the drawer with a swipe, as a phone's chat apps have it: a swipe to the right across the
 * chat pulls it out under the finger. Not from the screen's edges, which belong to the system's
 * Back gesture (`edges.ts`: their real widths when the app's window says them), and not on what
 * scrolls sideways itself (a block of code, a row of chips)
 * or takes typing. A finger is read for a few pixels before the swipe is decided: mostly sideways
 * and to the right is the drawer's, anything else the page's. Where it settles as the finger lets
 * go is `fling.ts`'s (`drawer-pull.ts` moves it). Closing takes a swipe to the left across the open
 * drawer, unless what is under the finger still has more of itself to its right (the drawer's
 * pages before the last): past the last page the swipe is the drawer's and it follows the finger.
 */

import { type Edges, gestureEdges, inLeftEdge, inRightEdge } from './edges.ts'

export interface Point {
  readonly x: number
  readonly y: number
}

/** How far a finger moves before the swipe is decided: a tap's wobble is no swipe. */
export const DECIDE = 10

/**
 * What a finger's path from `start` to `now` is: the drawer's swipe, the page's (a scroll, a
 * swipe the other way, one from the system's edge), or not decided yet.
 */
export function swipeOf(
  start: Point,
  now: Point,
  edges: Edges = gestureEdges(),
): 'drawer' | 'page' | null {
  const dx = now.x - start.x
  const dy = now.y - start.y
  if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE) return null
  return !inLeftEdge(start.x, edges) && dx > 0 && dx >= 1.5 * Math.abs(dy) ? 'drawer' : 'page'
}

/** Can scroll sideways (a row of chips, a block of code, the drawer's pages). */
export function scrollsSideways(element: Element): boolean {
  if (element.scrollWidth <= element.clientWidth) return false
  const overflow = getComputedStyle(element).overflowX
  return overflow === 'auto' || overflow === 'scroll'
}

/** Has more to its right: a swipe to the left scrolls it on until its end. */
export const moreToTheRight = (element: Element): boolean =>
  scrollsSideways(element) && element.scrollLeft + element.clientWidth < element.scrollWidth - 1

/**
 * What a finger's path is on the open drawer: its swipe shut, the page's, or not decided yet. A
 * swipe to the left from the right edge is the system's Back, which shuts the drawer its own way.
 */
export function shutOf(
  start: Point,
  now: Point,
  edges: Edges = gestureEdges(),
): 'drawer' | 'page' | null {
  const dx = now.x - start.x
  const dy = now.y - start.y
  if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE) return null
  return !inRightEdge(start.x, edges) && dx < 0 && -dx >= 1.5 * Math.abs(dy) ? 'drawer' : 'page'
}

/** Where a swipe starts, and by what: a trackpad's selects no words, so a field keeps none of it. */
export interface SwipeFrom {
  readonly target: EventTarget | null
  readonly trackpad: boolean
}

const FIELDS = 'input, textarea, [contenteditable]'

/** Whether a swipe to the left that starts `from` a place in the open `drawer` is the drawer's. */
export function shuttable({ target, trackpad }: SwipeFrom, drawer: Element): boolean {
  if (!(target instanceof Element) || !drawer.contains(target)) return false
  if (!trackpad && target.closest(FIELDS)) return false
  for (let element: Element | null = target; element; element = element.parentElement) {
    // A row the app turns itself (the drawer's pages) says it has more to its right.
    if (moreToTheRight(element) || element.hasAttribute('data-more-right')) return false
    if (element === drawer) break
  }
  return true
}

/** Whether a swipe that starts `from` a place is the page's, not the element's own; `within` is a
 *  page inside a sheet, whose swipe is its own. */
export function swipeable({ target, trackpad }: SwipeFrom, within: Element | null = null): boolean {
  if (!(target instanceof Element) || target.closest('[data-vaul-no-drag]')) return false
  if (!trackpad && target.closest(FIELDS)) return false
  if (within === null && target.closest('[role="dialog"], .lx-drawer-veil, .lx-popover'))
    return false
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (scrollsSideways(element)) return false
    if (element === within) break
  }
  return true
}

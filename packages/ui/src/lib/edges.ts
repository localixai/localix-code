/**
 * The strips at the screen's left and right edges that the system keeps for its Back gesture,
 * in the page's pixels. A swipe that starts in one is the system's: the page's own swipes (the
 * drawer pulled out to the right, pushed shut to the left) leave it alone rather than fight it,
 * and the drawer opens from a swipe anywhere across the chat, so it never needs the edge.
 *
 * Where the app's window knows the real strips (Android's system gesture insets, which follow
 * the person's Back sensitivity and are zero with the three buttons), the host sets them
 * (`setGestureEdges`); a page with no app around it keeps a strip a finger wide on each side, as
 * a phone's browser has the same gesture there.
 */

export interface Edges {
  /** The strip at the left edge, in pixels from it. */
  readonly left: number
  /** The strip at the right edge, in pixels from it. */
  readonly right: number
}

/** A finger's width: the strip kept on each side where the page cannot ask how wide it is. */
export const FINGER_EDGE = 28

let edges: Edges = { left: FINGER_EDGE, right: FINGER_EDGE }

/** The strips as the host last said them, or a finger's width each. */
export const gestureEdges = (): Edges => edges

const widthOf = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0)

/** Has the host's real strips used from now on; a negative or broken width counts as none. */
export function setGestureEdges(next: Edges): void {
  edges = { left: widthOf(next.left), right: widthOf(next.right) }
}

/** Whether `x` lies in the left strip. */
export const inLeftEdge = (x: number, at: Edges): boolean => x < at.left

/** Whether `x` lies in the right strip of a page `width` wide (the window's, by default). */
export function inRightEdge(x: number, at: Edges, width = globalThis.innerWidth): boolean {
  return typeof width === 'number' && Number.isFinite(width) && x > width - at.right
}

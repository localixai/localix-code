/**
 * A row of pages a finger turns, with no page in it: the pages stand side by side on one track
 * the app moves by `transform` (the browser keeps only the lists' own scroll, up and down), so one
 * owner reads every sideways move and nothing else snaps the row on its own. A touch is read for a
 * few pixels before its axis is fixed for the rest of it; a sideways one is the row's only while
 * the row has a page that way (else it is the drawer's swipe shut, or nothing), and never from the
 * screen's edges, where the system's Back lives. As the finger lets go, a flick turns the page its
 * way, else it turns past half a page, else it goes back; the row then glides there by the one
 * settling ease (`fling.ts`). `drawer/use-pager.ts` plays this; `tests/pager.test.ts` holds it.
 */
import { FLICK, rubber } from './fling.ts'

/** How far a finger moves before its axis is fixed: a tap's wobble is no swipe. */
export const AXIS_PX = 8

/** The axis of a move `dx`, `dy` from where the finger came down; null while it is too short. */
export function axisOf(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_PX) return null
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
}

/**
 * Where the row takes the finger that came down at `from` and is at `now` as its axis is fixed:
 * past the pixels the axis took, so the row does not jump by them, and no further, so a finger
 * first heard of far along (a busy page) still counts for its whole way.
 */
export const takenAt = (from: number, now: number): number =>
  from + Math.sign(now - from) * Math.min(AXIS_PX, Math.abs(now - from))

/** Whether a sideways move `dx` on page `index` of `count` turns the row: it has a page that way. */
export function pagerTakes(index: number, count: number, dx: number): boolean {
  return dx < 0 ? index < count - 1 : index > 0
}

/**
 * The row's offset, in pixels, for a finger `moved` from where it took the row on page `index`:
 * one to one between the first page and the last, a rubber band past them.
 */
export function offsetAt(index: number, count: number, moved: number, width: number): number {
  const raw = -index * width + moved
  const least = -(count - 1) * width
  if (raw > 0) return rubber(raw, width)
  if (raw < least) return least - rubber(least - raw, width)
  return raw
}

/** Where the row stands for an offset, in pages: 1.5 is half way from the second to the third. */
export const pagesAt = (offset: number, width: number): number => -offset / Math.max(width, 1)

/**
 * The page the row comes to as the finger lets go, `moved` pixels from page `index` at `speed`
 * (pixels per millisecond, negative toward the next page): a flick turns one page its way, else a
 * move past half a page turns one, else it stays; never past the ends.
 */
export function pageAfter(at: {
  readonly index: number
  readonly count: number
  readonly moved: number
  readonly speed: number
  readonly width: number
}): number {
  const { index, count, moved, speed, width } = at
  const step =
    Math.abs(speed) >= FLICK
      ? -Math.sign(speed)
      : Math.abs(moved) > width / 2
        ? -Math.sign(moved)
        : 0
  return Math.min(count - 1, Math.max(0, index + step))
}

/**
 * The pages drawn while the row goes from `from` to `to` (in pages, either may stand between two):
 * every page the row passes over, and no other. A page out of this span is not painted at all, so
 * the phone's renderer never has a page's worth of stale or unpainted pixels to show mid-turn.
 */
export function pagesDrawn(from: number, to: number, count: number): { lo: number; hi: number } {
  const last = Math.max(count - 1, 0)
  const lo = Math.min(Math.max(Math.floor(Math.min(from, to)), 0), last)
  const hi = Math.min(Math.max(Math.ceil(Math.max(from, to)), 0), last)
  return { lo, hi }
}

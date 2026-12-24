/**
 * Where a note written over a page stands (TERM-173): under its element, its left edge on the
 * element's; over it where there is no room under; and at the page's near edge while the element is
 * out of sight or takes the whole page, so what is being typed is never lost from view. Pure: every
 * rectangle is in the page's slot, from its top-left.
 */
import type { PageSize } from './web-pages.ts'

export interface Box extends PageSize {
  readonly x: number
  readonly y: number
}

/** `at` kept between `least` and `most`; `least` where there is no room for both. */
const within = (at: number, least: number, most: number): number =>
  Math.max(least, Math.min(at, most))

/** The note's top-left: `gap` from the element, and no nearer than that to the slot's edges. */
export function notePlace(
  element: Box,
  note: PageSize,
  room: PageSize,
  gap: number,
): { readonly x: number; readonly y: number } {
  const lowest = room.height - note.height - gap
  const under = element.y + element.height + gap
  const over = element.y - note.height - gap
  const y = under <= lowest || over < gap ? under : over
  return {
    x: within(element.x, gap, room.width - note.width - gap),
    y: within(y, gap, lowest),
  }
}

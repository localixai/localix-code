/**
 * A phone's page over the chat (Settings, its sections, a section's own pages) goes back the way
 * the person came, and a swipe to the right across it is that Back, as the ‹ in its top line and
 * the system's gesture are; never the drawer, which opens from the chat alone. The page follows
 * the finger and uncovers what Back leads to: the chat (the list, or a section opened straight
 * from the chat) or Settings' list (a section opened from it) slides out from under it one to one;
 * a section's own page, whose page before is not drawn beneath it, gives way a quarter as far, as
 * the system's own Back does. Let go, a flick or a move past half goes back, else the page
 * returns. This file says what moves and how far; `workspace/use-page-swipe.ts` reads the
 * finger, `back-follow.ts` the system's gesture.
 */
import { settlesOpen } from './fling.ts'

/** What Back from the page shown uncovers (`home/settings-at.ts`, `pageUnder`). */
export type Under = 'chat' | 'list' | 'page'

let underNow: () => Under = () => 'chat'

/** What Back from the page shown uncovers now, as the page's owner tells it (`tellPageUnder`). */
export const pageUnderNow = (): Under => underNow()

/** Tells this file where Back from the page leads (Settings knows; the system's gesture asks). */
export function tellPageUnder(under: () => Under): void {
  underNow = under
}

/** How far a page whose page before is not drawn beneath it gives way, as a share of the finger. */
export const PAGE_GIVE = 0.25

/** Where the page stands for a finger `moved` to the right, on a screen `width` wide. */
export function pageShift(moved: number, width: number, under: Under): number {
  const along = Math.min(Math.max(moved, 0), width)
  return under === 'page' ? along * PAGE_GIVE : along
}

/** Whether the page let go `moved` pixels along at `speed` (positive to the right) goes back. */
export const pageGoesBack = (moved: number, speed: number, width: number): boolean =>
  settlesOpen(Math.max(moved, 0), speed, width)

/** The page that moves for `under`, and the list shown beneath it while it moves. */
export interface PageParts {
  readonly moving: HTMLElement
  /** Settings' frame, marked while its list is uncovered (`data-peek`); null where none is. */
  readonly peek: HTMLElement | null
}

/** The phone's page now and what moves for `under`; null with no page over the chat. */
export function pageParts(root: ParentNode, under: Under): PageParts | null {
  const layer = root.querySelector<HTMLElement>('.lx-window[data-phone] .lx-layer-main')
  if (layer === null) return null
  if (under === 'chat') return { moving: layer, peek: null }
  const section = layer.querySelector<HTMLElement>('.lx-settings[data-open] > .lx-settings-page')
  if (section === null) return { moving: layer, peek: null }
  return { moving: section, peek: under === 'list' ? section.parentElement : null }
}

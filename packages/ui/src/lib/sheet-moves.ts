/**
 * How a finger moves a sheet from the bottom, with no page in it: its stops (it opens at its
 * lowest height, a swipe up lets it rise to the whole screen, a swipe down from there brings it
 * back to the lowest, a longer one or one from the lowest shuts it), the moment letting go would
 * shut it (felt once each time a drag passes it), and a release that is a flick toward the edge,
 * which shuts it even where the drag's whole speed would put it back. The speed is the finger's
 * over its last moments (`fling.ts`). `controls/touch-sheet.tsx` plays these; `tests/sheet-moves`
 * holds them.
 */
import type { Sample } from './fling.ts'
import { FLICK, velocity } from './fling.ts'

/**
 * The heights a sheet opens at, one per kind, as shares of the screen; each rises to the whole of
 * it. A choice (a menu, a picker, Add) has none: it takes what it holds, up to `--lx-sheet-first`,
 * and rises when that cuts it short. A place to work in (where to work, a computer, a page of the
 * app) opens at most of the screen; a document (a file, a change, a terminal) at all but a sliver,
 * so its corners still say it is a sheet a swipe down shuts.
 */
export const SHEET_STOPS = {
  place: [0.8, 1],
  document: [0.98, 1],
} as const satisfies Record<string, readonly number[]>

/** How far a finger moves a half sheet up, or a whole one down, to go to the other stop. */
export const RISE_PX = 48

/**
 * How far a sheet is dragged toward its edge, as a share of what shows of it, before letting go
 * shuts it: a fifth, as a phone's own sheets do, slow or quick (a quick flick shuts it sooner).
 */
export const CLOSE_SHARE = 0.2

/** A share of the screen as a CSS length, whole hundredths: `0.55` is `55dvh`, never 55.000…1. */
export const screens = (share: number): string => `${Math.round(share * 10_000) / 100}dvh`

/**
 * The sheet's height at rest: its lowest (a CSS length: a share of the screen for a sheet with
 * stops, the height it was measured at for one that takes what it holds), or the whole screen.
 */
export const stopHeight = (lowest: string, full: boolean): string => (full ? '100dvh' : lowest)

/** A sheet following a finger `up` pixels above where it started, to the screen's top. */
export const risingHeight = (lowest: string, up: number): string =>
  `min(100dvh, calc(${lowest} + ${Math.max(0, up)}px))`

/** Whether a drag that moved `moved` pixels down (negative: up) leaves the sheet whole. */
export function fullAfter(full: boolean, moved: number): boolean {
  if (!full && moved < -RISE_PX) return true
  if (full && moved > RISE_PX) return false
  return full
}

/** Whether a rise of `up` pixels is past the point where letting go raises the sheet. */
export const risesPast = (up: number): boolean => up > RISE_PX

/** Whether a drag at `share` of the way to the edge would shut the sheet if let go now. */
export const shutsAt = (share: number): boolean => share >= CLOSE_SHARE

/**
 * Whether a release shuts the sheet as a flick: the finger's speed over its last moments, toward
 * the edge (`toward` 1 for a sheet from the bottom), at least a flick's. A drag turned back before
 * letting go is no flick.
 */
export function flicksShut(samples: readonly Sample[], toward: 1 | -1): boolean {
  return toward * velocity(samples) >= FLICK
}

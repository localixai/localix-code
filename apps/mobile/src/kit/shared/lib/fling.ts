/**
 * The physics of a finger's drag, with no page in it: how fast the finger went as it let go
 * (over its last moments, not the whole drag, so a slow drag ended by a flick is a flick), where
 * that speed would carry what it moved, and the give past an end (a rubber band: the further,
 * the stiffer). The drawer's pull and the sheets' drags read these; `tests/fling.test.ts` holds them.
 */

export interface Sample {
  /** Milliseconds, from any clock that only goes forward. */
  readonly at: number
  /** The finger's place along the drag's axis, in pixels. */
  readonly x: number
}

/** The stretch of the drag's end its speed is read over. */
export const RECENT_MS = 100

/** The slowing of a thrown sheet, in pixels per millisecond squared: a phone's own lists'. */
const DECELERATION = 0.0025

/** The speed, in pixels per millisecond, past which a release is a flick whatever the place. */
export const FLICK = 0.5

/** Keeps the samples of the last `RECENT_MS`, `next` added. */
export function track(samples: readonly Sample[], next: Sample): Sample[] {
  const kept = samples.filter((each) => next.at - each.at <= RECENT_MS)
  return [...kept, next]
}

/** The finger's speed at its last sample, in pixels per millisecond (signed along the axis). */
export function velocity(samples: readonly Sample[]): number {
  const first = samples[0]
  const last = samples.at(-1)
  if (first === undefined || last === undefined || last.at <= first.at) return 0
  return (last.x - first.x) / (last.at - first.at)
}

/** Where a thing let go at `offset` with `speed` comes to rest by itself. */
export function project(offset: number, speed: number): number {
  return offset + (speed * Math.abs(speed)) / (2 * DECELERATION)
}

/**
 * How far a thing pulled `over` pixels past its end shows it: a little at first, then less and
 * less, never more than a fifth of `size`.
 */
export function rubber(over: number, size: number): number {
  if (over <= 0) return 0
  const limit = size * 0.2
  return limit * (1 - 1 / ((over * 0.55) / limit + 1))
}

/**
 * Whether a drawer `width` wide, let go `shown` pixels open at `speed` (positive opens), settles
 * open: a flick decides by its way; otherwise where its speed would carry it, past half.
 */
export function settlesOpen(shown: number, speed: number, width: number): boolean {
  if (Math.abs(speed) >= FLICK) return speed > 0
  return project(shown, speed) >= width / 2
}

/**
 * The physics of a finger's drag, with no page in it: how fast the finger went as it let go
 * (over its last moments, not the whole drag, so a slow drag ended by a flick is a flick), where
 * that speed would carry what it moved, and the give past an end (a rubber band: the further,
 * the stiffer), and how long what was let go glides on to its rest. The drawer's pull and the
 * phone's sheets read these; `tests/fling.test.ts` holds them.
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

/**
 * Keeps the samples of the last `RECENT_MS`, `next` added. With none that recent the last one known
 * stays: a page too busy to be told the moves between hears only that the finger went from there
 * to here, and the way between is its speed.
 */
export function track(samples: readonly Sample[], next: Sample): Sample[] {
  const recent = samples.filter((each) => next.at - each.at <= RECENT_MS)
  return [...(recent.length > 0 ? recent : samples.slice(-1)), next]
}

/**
 * The samples once the finger lifts at `lift`, which may carry the last stretch, or all of it. A
 * lift where the last move was adds nothing: the finger is let go as its moves left it.
 */
export const lifted = (samples: readonly Sample[], lift: Sample): Sample[] =>
  lift.x === samples.at(-1)?.x ? [...samples] : track(samples, lift)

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
 * How far out a drawer `width` wide shows for a finger that would put its edge at `raw`: as far
 * as the finger up to its width, a rubber band past it, never past its shut place.
 */
export const reach = (raw: number, width: number): number =>
  Math.max(0, Math.min(raw, width) + rubber(raw - width, width))

/**
 * Whether a drawer `width` wide, let go `shown` pixels open at `speed` (positive opens), settles
 * open: a flick decides by its way; otherwise where its speed would carry it, past half.
 */
export function settlesOpen(shown: number, speed: number, width: number): boolean {
  if (Math.abs(speed) >= FLICK) return speed > 0
  return project(shown, speed) >= width / 2
}

/** The ease a thing let go settles by: quick from the finger's speed, slow to land (`drawer.css`). */
export const SETTLE_EASE = 'var(--lx-ease-settle)'
/** The ease's speed at its start, against its average: a glide begun at the finger's speed. */
const EASE_START = 2.25
const SHORTEST_MS = 160
const LONGEST_MS = 420
/** The slowest a glide is taken to start, so a thing let go at rest still lands soon. */
const LEAST_SPEED = 0.6

/**
 * How long a thing let go `remaining` pixels from its rest at `speed` glides there: at the
 * finger's speed, never quicker than a blink or slower than a page; at once under reduced motion.
 */
export function glideMs(remaining: number, speed: number, reduced: boolean): number {
  if (reduced) return 0
  const ms = (EASE_START * Math.abs(remaining)) / Math.max(Math.abs(speed), LEAST_SPEED)
  return Math.min(LONGEST_MS, Math.max(SHORTEST_MS, ms))
}

/**
 * Pure math for terminal scrolling: history bounds clamping so wheel/fling never sends
 * wasted RPCs past the top or bottom of scrollback, and exponential inertial fling physics.
 */

/** Bounds of the terminal's history, used to skip no-op scroll calls past the top or bottom. */
export interface ScrollBounds {
  /** Rows of history below the current view (0 when already at the live screen). */
  readonly back: number
  /** Total rows in history plus screen. */
  readonly history: number
  /** Visible screen rows. */
  readonly rows: number
}

/** Whether scrolling by `rows` (negative = up into history) would leave the viewport unchanged. */
export function scrollClamped(rows: number, bounds: ScrollBounds | undefined): boolean {
  if (bounds === undefined || rows === 0) return false
  if (rows > 0 && bounds.back <= 0) return true
  if (rows < 0 && bounds.back >= Math.max(0, bounds.history - bounds.rows)) return true
  return false
}

/** Momentum fling physics: exponential time constant (ms) and start/stop speeds (px/ms). */
export const FLING_MIN_START = 0.15
export const FLING_STOP = 0.04
const FLING_TAU_MS = 325
const MAX_FRAME_DT_MS = 64

/** One animation frame of inertial touch scrolling: returns whole rows moved, leftover pixels,
 *  and the decayed velocity (px/ms). */
export function flingStep(
  vel: number,
  dtMs: number,
  leftPx: number,
  rowPx: number,
): { readonly rows: number; readonly left: number; readonly velocity: number } {
  const dt = Math.min(MAX_FRAME_DT_MS, Math.max(0, dtMs))
  const decay = Math.exp(-dt / FLING_TAU_MS)
  const nextVel = vel * decay
  const movedPx = ((vel + nextVel) / 2) * dt
  const total = leftPx + movedPx
  const rows = Math.trunc(total / rowPx)
  return { rows, left: total - rows * rowPx, velocity: nextVel }
}

/**
 * Pure math for terminal scrolling and sizing: history bounds clamping so wheel/fling never sends
 * wasted RPCs past the top or bottom of scrollback, the arrows a full-screen program gets instead,
 * exponential inertial fling physics, and
 * viewport-aware initial cell sizing / dual-viewer mismatch detection.
 */
import type { CellSize, TerminalKey } from '@localix-code/contracts'

import { pressed } from '../controls/terminal-keys.ts'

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
export function scrollClamped(rows: number, bounds: ScrollBounds): boolean {
  if (rows === 0) return false
  if (rows > 0 && bounds.back <= 0) return true
  if (rows < 0 && bounds.back >= Math.max(0, bounds.history - bounds.rows)) return true
  return false
}

/** The most arrows one turn of the wheel or one drag sends a full-screen program. */
const MOST_ARROWS = 10

/** Scrolling by `rows` (negative = up) as the arrow keys a full-screen program takes instead. */
export function arrowKeys(rows: number): readonly TerminalKey[] {
  const arrow = pressed(rows < 0 ? 'ArrowUp' : 'ArrowDown')
  return Array.from({ length: Math.min(MOST_ARROWS, Math.abs(rows)) }, () => arrow)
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

/** Difference (in cells) above which another device's PTY size warrants offering a Fit button. */
const MISMATCH_CELLS = 3

/** Whether the terminal's current PTY size differs noticeably from this viewport's fitted size. */
export function isSizeMismatch(screen: CellSize, fitted: CellSize | null): boolean {
  if (fitted === null) return false
  return (
    Math.abs(screen.cols - fitted.cols) >= MISMATCH_CELLS ||
    Math.abs(screen.rows - fitted.rows) >= MISMATCH_CELLS
  )
}

/** Picks a sensible initial pixel box for a brand-new or unmeasured terminal from the current
 *  viewport so phones start at ~42-46 cols instead of a hardcoded 800x480 desktop box, and a
 *  zero-sized opening sheet never sends 1x1 to the daemon. */
export function initialTerminalBox(
  rect?: { readonly width: number; readonly height: number } | null,
  viewport?: { readonly width: number; readonly height: number } | null,
): { readonly width: number; readonly height: number } {
  if (rect && rect.width >= 60 && rect.height >= 40) {
    return { width: rect.width, height: rect.height }
  }
  const vw = viewport?.width ?? (typeof window === 'undefined' ? 800 : window.innerWidth)
  const vh = viewport?.height ?? (typeof window === 'undefined' ? 480 : window.innerHeight)
  const width = vw > 0 ? Math.min(800, Math.max(240, vw - 32)) : 800
  const height = vh > 0 ? Math.min(480, Math.max(180, Math.round(vh * 0.6))) : 480
  return { width, height }
}

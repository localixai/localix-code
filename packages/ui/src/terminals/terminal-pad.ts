/**
 * How a terminal fits the place it is shown in and answers a finger. Its size is the place's, in
 * cells of the font: the width says the columns and the height the rows, so a phone turned or its
 * keyboard up sizes the program again. Touch drag, pinch-to-zoom, and inertial fling live in
 * `terminal-touch.ts`, and font size is persisted per device under 'lx-term-font'.
 */
import type { CellSize, TerminalKey } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { onResizeReleased, resizeHeld } from '../lib/held-resize.ts'
import { keptSetting } from '../lib/preferences.ts'
import {
  flingStep,
  initialTerminalBox,
  isSizeMismatch,
  scrollClamped,
  type ScrollBounds,
} from './terminal-scroll-math.ts'
import { usePadTouch } from './terminal-touch.ts'

export { flingStep, initialTerminalBox, isSizeMismatch, scrollClamped, type ScrollBounds }

/** The font's size in px: its least, its most, desktop default, and touch default. */
export const FONT = { least: 9, most: 22, first: 13, touch: 14 } as const
/** A cell of the monospace font, by its size: as wide as 0.6 of it, as tall as its line. */
export const CELL = { wide: 0.6, tall: 1.3 } as const
const WIDE = CELL.wide
const TALL = CELL.tall
/** Trailing delay (ms) to coalesce rapid window/keyboard ResizeObserver ticks into one PTY resize. */
const RESIZE_SETTLE_MS = 48
/** Safety margin (px) so subpixel rounding never clips the rightmost column or bottom row. */
const FIT_SLOP_PX = 2

/** A count of cells as the daemon takes it: 1 to 1000. */
const cellsOf = (cells: number) => Math.min(1000, Math.max(1, Math.floor(cells)))

/** The cells a place of `width` by `height` px holds at `font`: never less than one each way. */
export function fit(width: number, height: number, font: number): { cols: number; rows: number } {
  return { cols: cellsOf(width / (font * WIDE)), rows: cellsOf(height / (font * TALL)) }
}

/** Initial cell size for a new or unmeasured terminal, sized to the active viewport. */
export function initialTerminalSize(
  font: number,
  rect?: { readonly width: number; readonly height: number } | null,
): CellSize {
  const box = initialTerminalBox(rect)
  return fit(box.width, box.height, font)
}

/** Default font size when the device has no saved preference: slightly larger on touch screens. */
function defaultFont(): number {
  if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) {
    return FONT.touch
  }
  return FONT.first
}

/** The terminals' font size this device keeps: one out of range or unreadable uses the default. */
const fontKept = keptSetting(
  'lx-term-font',
  (raw) => {
    const kept = Number(raw)
    return kept >= FONT.least && kept <= FONT.most ? kept : defaultFont()
  },
  String,
)

/** The font size this device keeps for terminals. */
export const keptFont = (): number => fontKept.read()

/** Calls `listener` whenever the kept font changes, here or in another window; answers the stop. */
export const watchFont = (listener: () => void): (() => void) => fontKept.watch(listener)

/** Keeps `size` as this device's terminal font, held to its range, and tells every terminal. */
export function keepFont(size: number): void {
  fontKept.write(Math.min(FONT.most, Math.max(FONT.least, Math.round(size))))
}

export interface PadOptions {
  /** The place the screen is drawn in, its padding taken off. */
  readonly place: RefObject<HTMLElement | null>
  readonly resize: (cols: number, rows: number) => void
  readonly scroll: (rows: number) => void
  readonly type: (keys: readonly TerminalKey[]) => void
  /** A full-screen program's own screen, with no history to move through. */
  readonly alternate: boolean
  /** History bounds for stopping inertial fling cleanly at top/bottom. */
  readonly bounds?: ScrollBounds
}

/** Measures the unscaled target cell size (`10ch` × `1.3em`) from `.lx-term-font-measure` on the
 *  outer `.lx-signin-term` container (never the shrunk `<pre>`), avoiding shrink spirals when
 *  viewing a wide desktop terminal on a narrow phone. Also publishes `--lx-term-cell` so own-sized
 *  screens render at 100% of `--lx-term-font` with zero clipping. */
export function measureFittedSize(element: HTMLElement, font: number): CellSize | null {
  const { width, height } = element.getBoundingClientRect()
  if (width <= 0 || height <= 0) return null
  let wide = font * WIDE
  let tall = font * TALL
  const probe = element.querySelector<HTMLElement>('.lx-term-font-measure')
  if (probe !== null) {
    const rect = probe.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      wide = rect.width / 10
      tall = rect.height
      const host = probe.parentElement
      if (host !== null && font > 0) {
        const ratio = Math.ceil((wide / font) * 1000) / 1000
        host.style.setProperty('--lx-term-cell', String(Math.max(0.5, Math.min(0.8, ratio))))
      }
    }
  }
  return {
    cols: cellsOf(Math.max(0, width - FIT_SLOP_PX) / wide),
    rows: cellsOf(Math.max(0, height - FIT_SLOP_PX) / tall),
  }
}

/** Observes `place` and reports fitted cell sizes, debounced and paused while hidden so background
 *  mobile tabs never steal PTY dimensions from an active desktop viewer. */
function usePadResize(
  place: RefObject<HTMLElement | null>,
  font: number,
  setFitted: (size: CellSize) => void,
  latest: RefObject<{
    readonly font: number
    readonly resize: (cols: number, rows: number) => void
  }>,
): void {
  useEffect(() => {
    const element = place.current
    if (element === null) return undefined
    let last: CellSize | null = null
    let timer: number | null = null
    const emit = () => {
      timer = null
      if (resizeHeld() || document.visibilityState === 'hidden') return
      const next = measureFittedSize(element, latest.current.font)
      if (next === null) return
      if (last !== null && last.cols === next.cols && last.rows === next.rows) return
      last = next
      setFitted(next)
      latest.current.resize(next.cols, next.rows)
    }
    const schedule = () => {
      if (resizeHeld() || document.visibilityState === 'hidden') return
      if (timer !== null) clearTimeout(timer)
      timer = window.setTimeout(emit, RESIZE_SETTLE_MS)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') emit()
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(element)
    const vv = window.visualViewport
    vv?.addEventListener('resize', schedule)
    document.addEventListener('visibilitychange', onVisible)
    const stop = onResizeReleased(emit)
    emit()
    return () => {
      if (timer !== null) clearTimeout(timer)
      observer.disconnect()
      vv?.removeEventListener('resize', schedule)
      document.removeEventListener('visibilitychange', onVisible)
      stop()
    }
  }, [place, font, setFitted, latest])
}

export interface PadState {
  readonly font: number
  /** Latest fitted cell dimensions for this viewport, or null before first measurement. */
  readonly fitted: CellSize | null
  /** Re-measures and sends `resize` if visible (reclaims PTY size after another device resized). */
  readonly refit: () => void
}

/** The font size, fitted cell dimensions, and active-viewer refit helper. */
export function usePad({ place, resize, scroll, type, alternate, bounds }: PadOptions): PadState {
  const [font, setFont] = useState(keptFont)
  const [fitted, setFitted] = useState<CellSize | null>(null)
  const latest = useRef({ resize, scroll, type, alternate, font, bounds })
  latest.current = { resize, scroll, type, alternate, font, bounds }
  useEffect(() => watchFont(() => setFont(keptFont())), [])
  usePadResize(place, font, setFitted, latest)
  usePadTouch({ place, tall: TALL, bounds: FONT, setFont, commitFont: keepFont, latest })
  const refit = useCallback(() => {
    const element = place.current
    if (element === null || document.visibilityState === 'hidden') return
    const next = measureFittedSize(element, latest.current.font)
    if (next === null) return
    setFitted((prev) =>
      prev !== null && prev.cols === next.cols && prev.rows === next.rows ? prev : next,
    )
    latest.current.resize(next.cols, next.rows)
  }, [place])
  return { font, fitted, refit }
}

/**
 * How a terminal fits the place it is shown in and answers a finger. Its size is the place's, in
 * cells of the font: the width says the columns and the height the rows, so a phone turned or its
 * keyboard up sizes the program again. A finger dragged up or down moves through the history, a
 * row per row's height; on a full-screen program's own screen, which keeps no history, it sends the
 * arrows, as a terminal does there. Two fingers pinched set the font's size, which the device keeps
 * as its own (a setting of the preferences' owner, `lib/preferences.ts`, under 'lx-term-font'),
 * since it is how this screen reads, not the terminal's.
 */
import type { TerminalKey } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { onResizeReleased, resizeHeld } from '../lib/held-resize.ts'
import { keptSetting } from '../lib/preferences.ts'
import { useEffect, useRef, useState } from 'react'

import { pressed } from '../controls/terminal-keys.ts'
import type { Sample } from '../lib/fling.ts'
import { track, velocity } from '../lib/fling.ts'
import {
  FLING_MIN_START,
  FLING_STOP,
  flingStep,
  scrollClamped,
  type ScrollBounds,
} from './terminal-scroll-math.ts'

export { flingStep, scrollClamped, type ScrollBounds }

/** The font's size in px: its least, its most and its first. */
export const FONT = { least: 9, most: 22, first: 13 } as const
/** A cell of the monospace font, by its size: as wide as 0.6 of it, as tall as its line. */
export const CELL = { wide: 0.6, tall: 1.3 } as const
const WIDE = CELL.wide
const TALL = CELL.tall
/** The most arrows one drag sends at once. */
const MOST_ARROWS = 10
/** Finger travel (px) before a touch locks into scroll drag, keeping long-press selection intact. */
const DRAG_THRESHOLD = 8
/** Trailing delay (ms) to coalesce rapid window/keyboard ResizeObserver ticks into one PTY resize. */
const RESIZE_SETTLE_MS = 48

/** A count of cells as the daemon takes it: 1 to 1000. */
const cellsOf = (cells: number) => Math.min(1000, Math.max(1, Math.floor(cells)))

/** The cells a place of `width` by `height` px holds at `font`: never less than one each way. */
export function fit(width: number, height: number, font: number): { cols: number; rows: number } {
  return { cols: cellsOf(width / (font * WIDE)), rows: cellsOf(height / (font * TALL)) }
}

/** The terminals' font size this device keeps: one out of range or unreadable is the first. */
const fontKept = keptSetting(
  'lx-term-font',
  (raw) => {
    const kept = Number(raw)
    return kept >= FONT.least && kept <= FONT.most ? kept : FONT.first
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

const spread = (touches: TouchList) => {
  const [one, two] = [touches[0], touches[1]]
  return one && two ? Math.hypot(one.clientX - two.clientX, one.clientY - two.clientY) : 0
}

/** Sends whole rows scrolled by a finger drag (`rows > 0` means finger dragged down = scroll up). */
function emitTouchRows(rows: number, now: TouchPad): boolean {
  if (rows === 0) return true
  if (!now.alternate) {
    const by = -rows
    if (scrollClamped(by, now.bounds)) return false
    now.scroll(by)
    return true
  }
  const arrow = pressed(rows > 0 ? 'ArrowUp' : 'ArrowDown')
  now.type(Array.from({ length: Math.min(MOST_ARROWS, Math.abs(rows)) }, () => arrow))
  return true
}

/** Safety margin (px) so subpixel rounding never clips the rightmost column or bottom row. */
const FIT_SLOP_PX = 2

/** Measures the live rendered cell size (`1ch` × `1.3em`) from the terminal's hidden probe,
 *  falling back to the font-ratio estimate before first paint or in headless tests. */
function measureCell(
  element: HTMLElement,
  font: number,
): { readonly wide: number; readonly tall: number } {
  const probe = element.querySelector<HTMLElement>('.lx-term-measure')
  if (probe !== null) {
    const rect = probe.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return { wide: rect.width / 10, tall: rect.height }
  }
  return { wide: font * WIDE, tall: font * TALL }
}

/** Observes `place` and reports fitted cell sizes, debounced to avoid flooding remote PTYs. */
function usePadResize(
  place: RefObject<HTMLElement | null>,
  font: number,
  latest: RefObject<{
    readonly font: number
    readonly resize: (cols: number, rows: number) => void
  }>,
): void {
  useEffect(() => {
    const element = place.current
    if (element === null) return undefined
    let last: { cols: number; rows: number } | null = null
    let timer: number | null = null
    const emit = () => {
      timer = null
      if (resizeHeld()) return
      const { width, height } = element.getBoundingClientRect()
      if (width === 0 || height === 0) return
      const cell = measureCell(element, latest.current.font)
      const next = {
        cols: cellsOf(Math.max(0, width - FIT_SLOP_PX) / cell.wide),
        rows: cellsOf(Math.max(0, height - FIT_SLOP_PX) / cell.tall),
      }
      if (last !== null && last.cols === next.cols && last.rows === next.rows) return
      last = next
      latest.current.resize(next.cols, next.rows)
    }
    const schedule = () => {
      if (resizeHeld()) return
      if (timer !== null) clearTimeout(timer)
      timer = window.setTimeout(emit, RESIZE_SETTLE_MS)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(element)
    const vv = window.visualViewport
    vv?.addEventListener('resize', schedule)
    const stop = onResizeReleased(emit)
    emit()
    return () => {
      if (timer !== null) clearTimeout(timer)
      observer.disconnect()
      vv?.removeEventListener('resize', schedule)
      stop()
    }
  }, [place, font, latest])
}

/** Live callbacks read by touch scroll and inertial fling handlers. */
interface TouchPad {
  readonly font: number
  readonly alternate: boolean
  readonly scroll: (rows: number) => void
  readonly type: (keys: readonly TerminalKey[]) => void
  readonly bounds: ScrollBounds | undefined
}

interface DragState {
  startY: number
  y: number
  active: boolean
  samples: Sample[]
}

/** Runs exponential-decay inertial scrolling in rAF; returns a cancel function. */
function startFling(initialVelocity: number, latest: RefObject<TouchPad>): () => void {
  let raf: number | null = null
  let vel = initialVelocity
  let leftPx = 0
  let prevAt = performance.now()
  const tick = (nowAt: number) => {
    raf = null
    const step = flingStep(vel, nowAt - prevAt, leftPx, latest.current.font * TALL)
    prevAt = nowAt
    leftPx = step.left
    vel = step.velocity
    if (step.rows !== 0 && !emitTouchRows(step.rows, latest.current)) return
    if (Math.abs(vel) >= FLING_STOP && !latest.current.alternate) {
      raf = requestAnimationFrame(tick)
    }
  }
  raf = requestAnimationFrame(tick)
  return () => {
    if (raf !== null) cancelAnimationFrame(raf)
    raf = null
  }
}

/** Advances an active single-finger drag; returns whole rows scrolled (0 if still below threshold). */
function dragRows(drag: DragState, touch: Touch, at: number, font: number): number {
  if (!drag.active) {
    if (Math.abs(touch.clientY - drag.startY) < DRAG_THRESHOLD) return 0
    drag.active = true
  }
  drag.samples = track(drag.samples, { at, x: touch.clientY })
  const row = font * TALL
  const rows = Math.trunc((touch.clientY - drag.y) / row)
  drag.y += rows * row
  return rows
}

/** Handles pinch-to-zoom, rAF-batched touch scroll, and momentum fling on `place`. */
function usePadTouch(
  place: RefObject<HTMLElement | null>,
  setFont: (font: number) => void,
  latest: RefObject<TouchPad>,
): void {
  useEffect(() => {
    const element = place.current
    if (element === null) return undefined
    let drag: DragState | null = null
    let pinch: { spread: number; font: number } | null = null
    let pendingRows = 0
    let flushRaf: number | null = null
    let stopFling: (() => void) | null = null
    const cancelFling = () => {
      stopFling?.()
      stopFling = null
    }
    const flushDrag = () => {
      flushRaf = null
      const rows = pendingRows
      pendingRows = 0
      if (rows !== 0) emitTouchRows(rows, latest.current)
    }
    const start = (event: TouchEvent) => {
      cancelFling()
      if (event.touches.length === 2) {
        pinch = { spread: spread(event.touches), font: latest.current.font }
        drag = null
      } else if (event.touches.length === 1 && event.touches[0]) {
        const y = event.touches[0].clientY
        drag = { startY: y, y, active: false, samples: [{ at: event.timeStamp, x: y }] }
      }
    }
    const move = (event: TouchEvent) => {
      if (pinch !== null && event.touches.length === 2 && pinch.spread > 0) {
        event.preventDefault()
        const next = Math.round(pinch.font * (spread(event.touches) / pinch.spread))
        setFont(Math.min(FONT.most, Math.max(FONT.least, next)))
        return
      }
      const touch = event.touches[0]
      if (drag === null || touch === undefined) return
      const rows = dragRows(drag, touch, event.timeStamp, latest.current.font)
      if (drag.active) event.preventDefault()
      if (rows === 0) return
      pendingRows += rows
      if (flushRaf === null) flushRaf = requestAnimationFrame(flushDrag)
    }
    const end = () => {
      if (pinch !== null) keepFont(latest.current.font)
      if (drag?.active && !latest.current.alternate) {
        const vel = velocity(drag.samples)
        if (Math.abs(vel) >= FLING_MIN_START) stopFling = startFling(vel, latest)
      }
      pinch = null
      drag = null
    }
    element.addEventListener('touchstart', start, { passive: true })
    element.addEventListener('touchmove', move, { passive: false })
    element.addEventListener('touchend', end)
    element.addEventListener('touchcancel', end)
    return () => {
      cancelFling()
      if (flushRaf !== null) cancelAnimationFrame(flushRaf)
      element.removeEventListener('touchstart', start)
      element.removeEventListener('touchmove', move)
      element.removeEventListener('touchend', end)
      element.removeEventListener('touchcancel', end)
    }
  }, [place, setFont, latest])
}

/** The font size, and the size sent whenever the place or the font changes. */
export function usePad({ place, resize, scroll, type, alternate, bounds }: PadOptions): number {
  const [font, setFont] = useState(keptFont)
  const latest = useRef({ resize, scroll, type, alternate, font, bounds })
  latest.current = { resize, scroll, type, alternate, font, bounds }
  useEffect(() => watchFont(() => setFont(keptFont())), [])
  usePadResize(place, font, latest)
  usePadTouch(place, setFont, latest)
  return font
}

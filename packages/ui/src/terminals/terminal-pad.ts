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

/** The font's size in px: its least, its most and its first. */
export const FONT = { least: 9, most: 22, first: 13 } as const
/** A cell of the monospace font, by its size: as wide as 0.6 of it, as tall as its line. */
export const CELL = { wide: 0.6, tall: 1.3 } as const
const WIDE = CELL.wide
const TALL = CELL.tall
/** The most arrows one drag sends at once. */
const MOST_ARROWS = 10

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
}

const spread = (touches: TouchList) => {
  const [one, two] = [touches[0], touches[1]]
  return one && two ? Math.hypot(one.clientX - two.clientX, one.clientY - two.clientY) : 0
}

/** The font size, and the size sent whenever the place or the font changes. */
export function usePad({ place, resize, scroll, type, alternate }: PadOptions): number {
  const [font, setFont] = useState(keptFont)
  const latest = useRef({ resize, scroll, type, alternate, font })
  latest.current = { resize, scroll, type, alternate, font }
  useEffect(() => {
    return watchFont(() => setFont(keptFont()))
  }, [])
  useEffect(() => {
    const element = place.current
    if (element === null) return undefined
    const measure = () => {
      // While an edge is held the pane follows the pointer and the grid stays; its program is
      // told the size once, as the edge is let go.
      if (resizeHeld()) return
      const { width, height } = element.getBoundingClientRect()
      if (width === 0 || height === 0) return
      const { cols, rows } = fit(width, height, latest.current.font)
      latest.current.resize(cols, rows)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const stop = onResizeReleased(measure)
    measure()
    return () => {
      observer.disconnect()
      stop()
    }
  }, [place, font])
  useEffect(() => {
    const element = place.current
    if (element === null) return undefined
    let drag: { y: number } | null = null
    let pinch: { spread: number; font: number } | null = null
    const start = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        pinch = { spread: spread(event.touches), font: latest.current.font }
        drag = null
      } else if (event.touches.length === 1 && event.touches[0]) {
        drag = { y: event.touches[0].clientY }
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
      event.preventDefault()
      const row = latest.current.font * TALL
      const rows = Math.trunc((touch.clientY - drag.y) / row)
      if (rows === 0) return
      drag.y += rows * row
      if (!latest.current.alternate) return latest.current.scroll(-rows)
      const arrow = pressed(rows > 0 ? 'ArrowUp' : 'ArrowDown')
      latest.current.type(
        Array.from({ length: Math.min(MOST_ARROWS, Math.abs(rows)) }, () => arrow),
      )
    }
    const end = () => {
      // The size a pinch left is kept, and every other terminal takes it.
      if (pinch !== null) keepFont(latest.current.font)
      pinch = null
      drag = null
    }
    element.addEventListener('touchstart', start, { passive: true })
    element.addEventListener('touchmove', move, { passive: false })
    element.addEventListener('touchend', end)
    element.addEventListener('touchcancel', end)
    return () => {
      element.removeEventListener('touchstart', start)
      element.removeEventListener('touchmove', move)
      element.removeEventListener('touchend', end)
      element.removeEventListener('touchcancel', end)
    }
  }, [place])
  return font
}

/**
 * The wheel over a terminal, a mouse's or a trackpad's: its turn in pixels (a device may count it
 * in lines or pages), added up into whole rows of the screen's font with the rest kept for the next
 * turn, so a trackpad's small moves still move; a burst held to a few dozen rows. On a full-screen
 * program's own screen that does not take the mouse (less, top, man) it is arrow keys, as a
 * desktop terminal sends there and a finger's drag does (`terminal-pad.ts`); anywhere else a
 * `wheel` key over the cell under the pointer, which the daemon gives to a program that takes the
 * mouse (an agent's screen, an editor) or turns into moving this view through the history. A pinch
 * (the wheel with Ctrl) is left to the page.
 */
import type { TerminalKey } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import { pressed } from '../controls/terminal-keys.ts'
import { CELL } from './terminal-pad.ts'

/** The most rows one turn moves: a flung wheel moves fast, never a flood of reports. */
const MOST_ROWS = 40
/** The most arrows one turn sends a full-screen program, as a finger's drag. */
const MOST_ARROWS = 10

/** What the screen shows: a full-screen program's own, and whether its program takes the mouse. */
export interface WheelScreen {
  readonly alternate: boolean
  readonly mouse: boolean
}

/** `WheelEvent.deltaMode`: pixels, lines, pages. */
const LINES = 1
const PAGES = 2

/** A turn of `delta` in its unit as pixels: a line is a row, a page the screen's rows. */
export function wheelPixels(delta: number, mode: number, row: number, rows: number): number {
  if (mode === LINES) return delta * row
  if (mode === PAGES) return delta * row * rows
  return delta
}

/** The whole rows `left` and a turn of `px` make, at most `MOST_ROWS`, and what is left over. */
export function wheelStep(left: number, px: number, row: number): { rows: number; left: number } {
  const total = left + px
  const whole = Math.trunc(total / row)
  const rows = Math.max(-MOST_ROWS, Math.min(MOST_ROWS, whole))
  return { rows, left: whole === rows ? total - whole * row : 0 }
}

/** `at` cells held to the screen's `most`, from 0. */
const held = (at: number, most: number) => Math.min(most - 1, Math.max(0, Math.floor(at)))

/** The cell at `x`, `y` px from the screen's top left, held to its `cols` by `rows`. */
export function wheelCell(
  x: number,
  y: number,
  font: number,
  size: { readonly cols: number; readonly rows: number },
): { x: number; y: number } {
  return { x: held(x / (font * CELL.wide), size.cols), y: held(y / (font * CELL.tall), size.rows) }
}

/** What a turn of `rows` over the cell `at` sends: arrows to a full-screen program that does not
 *  take the mouse, else the wheel itself. */
export function wheelKeys(
  rows: number,
  at: { readonly x: number; readonly y: number },
  screen: WheelScreen,
): readonly TerminalKey[] {
  if (!screen.alternate || screen.mouse) return [{ type: 'wheel', by: rows, x: at.x, y: at.y }]
  const arrow = pressed(rows < 0 ? 'ArrowUp' : 'ArrowDown')
  return Array.from({ length: Math.min(MOST_ARROWS, Math.abs(rows)) }, () => arrow)
}

/** What the wheel needs of a terminal: its place, its font, its size in cells, its screen, and
 *  the way to type into it (none while it takes no keys). */
export interface WheelOf {
  readonly place: RefObject<HTMLElement | null>
  readonly font: number
  readonly size: { readonly cols: number; readonly rows: number }
  readonly screen: WheelScreen
  readonly type: ((keys: readonly TerminalKey[]) => void) | null
}

/** Sends the wheel turned over `place` to the terminal by `type`; nothing while it takes no keys. */
export function useTerminalWheel({ place, font, size, screen, type }: WheelOf): void {
  const latest = useRef({ font, size, screen, type })
  latest.current = { font, size, screen, type }
  useEffect(() => {
    const element = place.current
    if (element === null) return undefined
    let left = 0
    const turn = (event: WheelEvent) => {
      const { font: now, size: cells, screen: shows, type: send } = latest.current
      if (send === null || event.ctrlKey) return
      event.preventDefault()
      const row = now * CELL.tall
      const px = wheelPixels(event.deltaY, event.deltaMode, row, cells.rows)
      const step = wheelStep(left, px, row)
      left = step.left
      if (step.rows === 0) return
      const box = element.getBoundingClientRect()
      const at = wheelCell(event.clientX - box.left, event.clientY - box.top, now, cells)
      send(wheelKeys(step.rows, at, shows))
    }
    element.addEventListener('wheel', turn, { passive: false })
    return () => element.removeEventListener('wheel', turn)
  }, [place])
}

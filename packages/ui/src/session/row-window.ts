/**
 * The rows of a long chat a transcript keeps in the page: the newest ones only, more of them as
 * the person reads up. A chat of thousands of rows drawn whole makes the browser walk every row on
 * each frame (its layout and its visibility checks), so a key typed in the composer waits on all
 * of them; a window of the last rows keeps each frame the size of what is on screen. The window
 * lives as long as its chat's screen, so each chat opened starts with it again.
 */
import { useCallback, useMemo, useState } from 'react'

/** How many of the newest rows a chat opens with. */
export const ROW_WINDOW = 60
/** How many more rows each step up shows. */
export const ROW_STEP = 60

export interface RowWindow<T> {
  /** The rows to draw, the newest last. */
  readonly rows: readonly T[]
  /** How many older rows are kept out of the page. */
  readonly hidden: number
  /** Shows the next older step of rows. */
  readonly grow: () => void
}

/** The last rows of `rows`, growing upward on `grow`. */
export function useRowWindow<T>(rows: readonly T[]): RowWindow<T> {
  const [shown, setShown] = useState(ROW_WINDOW)
  const visible = useMemo(() => (rows.length > shown ? rows.slice(-shown) : rows), [rows, shown])
  const grow = useCallback(() => setShown((now) => now + ROW_STEP), [])
  return { rows: visible, hidden: rows.length - visible.length, grow }
}

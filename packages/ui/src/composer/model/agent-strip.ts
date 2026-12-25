/**
 * The agents beside their pages (`model-sidebar.tsx`, `model-pages.tsx`), moved with them: the mark
 * under the chosen agent stands between two while the pages do, one to one under a finger and with
 * the same glide as it lets go. In a narrow picker they are a strip of chips, which brings the mark
 * to its middle; in a wide one (a phone unfolded, a tablet) a column, which brings the chosen row
 * into sight. The mark is one element cut to the row's shape wherever the row stands, so no row is
 * drawn anew on the way and the picker may turn from one to the other while it is open.
 */
import type { RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

import { lineAt } from '../../drawer/drawer-pages.tsx'
import { SETTLE_EASE } from '../../lib/fling.ts'
import { showRow } from '../../lib/scroll-own.ts'

/** How the pages tell the strip where they stand, in pages, and how long they glide there. */
export type StripMove = RefObject<((pages: number, ms: number) => void) | null>

/** Where the rows stand in their list, one way of it. */
type Spans = Parameters<typeof lineAt>[0]

/** The rows' places as last laid out, across and down the list, and the shape they are cut to. */
interface Laid {
  readonly rows: readonly HTMLElement[]
  readonly across: Spans
  readonly down: Spans
  readonly round: string
}
const NOT_LAID: Laid = { rows: [], across: [], down: [], round: '0' }

function laid(list: HTMLElement): Laid {
  const rows = [...list.querySelectorAll<HTMLElement>('[role="tab"]')]
  return {
    rows,
    across: rows.map((row) => ({ left: row.offsetLeft, width: row.offsetWidth })),
    down: rows.map((row) => ({ left: row.offsetTop, width: row.offsetHeight })),
    round: rows[0] ? getComputedStyle(rows[0]).borderTopLeftRadius : '0',
  }
}

export function useStrip(
  strip: RefObject<HTMLElement | null>,
  pages: StripMove | undefined,
  count: number,
): RefObject<HTMLSpanElement | null> {
  const mark = useRef<HTMLSpanElement>(null)
  const places = useRef(NOT_LAID)
  const at = useRef(0)
  const move = useCallback(
    (to: number, ms: number) => {
      at.current = to
      const [list, line] = [strip.current, mark.current]
      if (!list || !line) return
      const { rows, across, down, round } = places.current
      const { left, width } = lineAt(across, to)
      const { left: top, width: height } = lineAt(down, to)
      const [right, bottom] = [line.offsetWidth - left - width, line.offsetHeight - top - height]
      line.style.transition = ms > 0 ? `clip-path ${ms}ms ${SETTLE_EASE}` : 'none'
      line.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round ${round})`
      const middle = left + width / 2 - list.clientWidth / 2
      list.scrollTo({ left: middle, behavior: ms > 0 ? 'smooth' : 'instant' })
      // Only a column has a box that scrolls it; told of a row, not of a place between two.
      const row = rows[to]
      if (row && list.parentElement) showRow(list.parentElement, row, 'nearest')
    },
    [strip],
  )
  const measure = useCallback(() => {
    const [list, line] = [strip.current, mark.current]
    if (!list || !line) return
    // Let go first: the mark's own length of before would count in the list's of now.
    line.style.removeProperty('width')
    places.current = laid(list)
    line.style.width = `${list.scrollWidth}px`
    move(at.current, 0)
  }, [strip, move])
  // Before the pages first tell where they stand, which they do as they are laid.
  useLayoutEffect(() => {
    if (!pages) return undefined
    measure()
    pages.current = move
    return () => {
      pages.current = null
    }
  }, [pages, measure, move, count])
  useEffect(() => {
    const list = strip.current
    if (!pages || !list || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [pages, measure, strip])
  return mark
}

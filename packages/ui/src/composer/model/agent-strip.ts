/**
 * The strip of agents over their pages (`model-sidebar.tsx`, `model-pages.tsx`), moved with them:
 * the mark under the chosen agent stands between two while the pages do, and the strip brings it to
 * its middle, one to one under a finger and with the same glide as it lets go. The mark is one
 * element cut to the chip's shape, so no chip is drawn anew on the way.
 */
import type { RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

import { lineAt } from '../../drawer/drawer-pages.tsx'
import { SETTLE_EASE } from '../../lib/fling.ts'

/** How the pages tell the strip where they stand, in pages, and how long they glide there. */
export type StripMove = RefObject<((pages: number, ms: number) => void) | null>

export function useStrip(
  strip: RefObject<HTMLElement | null>,
  pages: StripMove | undefined,
  count: number,
): RefObject<HTMLSpanElement | null> {
  const mark = useRef<HTMLSpanElement>(null)
  const boxes = useRef<{ readonly left: number; readonly width: number }[]>([])
  const at = useRef(0)
  const move = useCallback(
    (to: number, ms: number) => {
      at.current = to
      const [list, line] = [strip.current, mark.current]
      if (!list || !line) return
      const { left, width } = lineAt(boxes.current, to)
      const right = line.offsetWidth - left - width
      line.style.transition = ms > 0 ? `clip-path ${ms}ms ${SETTLE_EASE}` : 'none'
      line.style.clipPath = `inset(0 ${right}px 0 ${left}px round ${line.offsetHeight}px)`
      const middle = left + width / 2 - list.clientWidth / 2
      list.scrollTo({ left: middle, behavior: ms > 0 ? 'smooth' : 'instant' })
    },
    [strip],
  )
  const measure = useCallback(() => {
    const [list, line] = [strip.current, mark.current]
    if (!list || !line) return
    const chips = [...list.querySelectorAll<HTMLElement>('[role="tab"]')]
    boxes.current = chips.map((chip) => ({ left: chip.offsetLeft, width: chip.offsetWidth }))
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

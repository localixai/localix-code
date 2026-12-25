/**
 * The place of a panel that stands over its anchor (`Popover`'s `over`: the title bar's search): its
 * top on the anchor's top, centred on it and at least as wide as asked, kept inside the page.
 */
import type { RefObject } from 'react'
import { useLayoutEffect, useState } from 'react'

/** The page's margin a panel keeps from either edge. */
export const EDGE = 8

/** Where an over panel stands, in the viewport's pixels: on its anchor, centred on it. */
export interface OverPlace {
  readonly position: 'fixed'
  readonly top: number
  readonly left: number
  readonly width: number
  readonly '--lx-over-height': string
}

/** The place of a panel at least `least` wide over the anchor's `box`, inside the page. */
export function overPlace(
  box: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
  least: number,
  page: number,
): OverPlace {
  const width = Math.min(Math.max(box.width, least), page - 2 * EDGE)
  const centred = box.left + box.width / 2 - width / 2
  const left = Math.min(Math.max(centred, EDGE), page - EDGE - width)
  return { position: 'fixed', top: box.top, left, width, '--lx-over-height': `${box.height}px` }
}

/** Where an over panel stands: on its anchor as it opens, again as the page is resized, once the
 *  page is laid out at its new size: a phone folded has another anchor in the first one's place. */
export function useOverPlace(
  open: boolean,
  least: number | null,
  anchor: RefObject<HTMLElement | null>,
): OverPlace | null {
  const [place, setPlace] = useState<OverPlace | null>(null)
  useLayoutEffect(() => {
    if (!open || least === null) {
      setPlace(null)
      return undefined
    }
    const measure = () => {
      const node = anchor.current
      if (node)
        setPlace(
          overPlace(node.getBoundingClientRect(), least, document.documentElement.clientWidth),
        )
    }
    measure()
    let laidOut = 0
    const resized = () => {
      cancelAnimationFrame(laidOut)
      laidOut = requestAnimationFrame(measure)
    }
    globalThis.addEventListener('resize', resized)
    return () => {
      cancelAnimationFrame(laidOut)
      globalThis.removeEventListener('resize', resized)
    }
  }, [open, least, anchor])
  return place
}

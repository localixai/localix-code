/**
 * Where a page's native view stands: the rectangle of its slot in the window, told to the platform
 * as it moves or resizes (a split dragged, the side folded), once a frame at most, each with a
 * revision that grows, so a late one is dropped. A native view lies over everything the page draws,
 * so while a dialog, a menu or a list stands over the slot, or the slot is out of sight (its tab
 * behind another), the view is hidden and the page keeps running behind it. A layer that holds the
 * slot (the sheet a page opens in on a phone) is the page's own place, not over it, and neither is
 * a sheet that one rose over. A motion of the
 * ui that moves the slot (the sheet rising) is no resize: the end of a motion of what holds the
 * slot, or of what is in it, tells the place again.
 */
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import type { PagePlace, WebPages } from './web-pages.ts'

/** What may be drawn over a page: the ui's dialogs and sheets, its menus and lists. */
const OVER = '[aria-modal="true"]:not([inert]), [role="menu"], [role="listbox"], [role="dialog"]'

/** Whether two rectangles share any area. */
const meet = (a: DOMRect, b: DOMRect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

const MODAL = '[aria-modal="true"]'

/** Whether modal `layer` lies under the one that holds the slot: each rises over those before it. */
const under = (layer: Element, holder: Element | null): boolean =>
  holder !== null &&
  layer.matches(MODAL) &&
  (layer.compareDocumentPosition(holder) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

/** Whether something of the ui stands over `slot` (neither inside it nor holding it). */
function covered(slot: Element): boolean {
  const own = slot.getBoundingClientRect()
  const holder = slot.closest(MODAL)
  return [...document.querySelectorAll(OVER)].some(
    (layer) =>
      !slot.contains(layer) &&
      !layer.contains(slot) &&
      !under(layer, holder) &&
      meet(layer.getBoundingClientRect(), own),
  )
}

/** The slot's place, or null while it is out of sight or covered. */
function placeOf(slot: Element, revision: number): PagePlace | null {
  const box = slot.getBoundingClientRect()
  if (box.width < 1 || box.height < 1 || covered(slot)) return null
  return { x: box.left, y: box.top, width: box.width, height: box.height, revision }
}

/** Keeps page `id`'s native view on `slot` while `shown`. */
export function usePagePlace(
  pages: WebPages | null,
  id: string,
  slot: RefObject<HTMLElement | null>,
  shown: boolean,
): void {
  const revision = useRef(0)
  useEffect(() => {
    const at = slot.current
    if (pages === null || at === null) return undefined
    let frame: number | null = null
    // The place last told: an unchanged one is not told again, as the chat streams beside it.
    let told: string | null = null
    const tell = () => {
      frame = null
      const now = shown ? placeOf(at, revision.current + 1) : null
      const key = now === null ? 'none' : `${now.x},${now.y},${now.width},${now.height}`
      if (key === told) return
      told = key
      revision.current += 1
      pages.place(id, now)
    }
    const soon = () => {
      frame ??= requestAnimationFrame(tell)
    }
    const sized = new ResizeObserver(soon)
    sized.observe(at)
    // An overlay comes and goes as nodes do; the window's own moves are resizes and scrolls.
    const layers = new MutationObserver(soon)
    layers.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inert', 'aria-modal', 'hidden'],
    })
    addEventListener('resize', soon)
    // A sheet's or a column's motion that holds the slot, or one inside it, ends where the slot now
    // stands; any other motion of the app moves nothing of it.
    const moved = ({ target }: Event) => {
      if (target instanceof Node && (target.contains(at) || at.contains(target))) soon()
    }
    document.addEventListener('transitionend', moved, true)
    document.addEventListener('animationend', moved, true)
    soon()
    return () => {
      sized.disconnect()
      layers.disconnect()
      removeEventListener('resize', soon)
      document.removeEventListener('transitionend', moved, true)
      document.removeEventListener('animationend', moved, true)
      if (frame !== null) cancelAnimationFrame(frame)
      revision.current += 1
      pages.place(id, null)
    }
  }, [pages, id, slot, shown])
}

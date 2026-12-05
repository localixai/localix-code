/**
 * Who owns a finger's drag over a sheet: the sheet when it closes it, the list when it scrolls.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/drawer-gesture.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { useEffect } from 'react'

/** The edges a drawer slides from (vaul's `direction`). */
export type DrawerEdge = 'top' | 'bottom' | 'left' | 'right'

/** A finger moves less than this before the gate decides who owns the gesture. */
const DECIDE_PX = 4

interface EdgeRule {
  /** The finger moves the way that closes the sheet, more along that axis than across it. */
  readonly closing: (dx: number, dy: number) => boolean
  /** An element under the finger would scroll instead (it is not at the end the drag leaves). */
  readonly scrolls: (element: Element) => boolean
}

/** Scrolled away from its top: a drag down scrolls it back first. */
const scrolledDown = (element: Element): boolean => element.scrollTop > 0

/** Can scroll sideways (a row of chips, the drawer's pages). */
function scrollsSideways(element: Element): boolean {
  if (element.scrollWidth <= element.clientWidth) return false
  const overflow = getComputedStyle(element).overflowX
  return ['auto', 'scroll'].includes(overflow)
}

/**
 * Has more to its right: a drag to the left scrolls it on until its end, and only then is the
 * left drawer's to close (the drawer's pages: past the last one, the drawer follows the finger).
 */
const moreToTheRight = (element: Element): boolean =>
  scrollsSideways(element) && element.scrollLeft + element.clientWidth < element.scrollWidth - 1

/** Has more to its left: a drag to the right scrolls it back until its start. */
const moreToTheLeft = (element: Element): boolean =>
  scrollsSideways(element) && element.scrollLeft > 1

const EDGES: { readonly [E in DrawerEdge]: EdgeRule } = {
  bottom: { closing: (dx, dy) => dy > Math.abs(dx), scrolls: scrolledDown },
  top: { closing: (dx, dy) => -dy > Math.abs(dx), scrolls: () => false },
  left: { closing: (dx, dy) => -dx > Math.abs(dy), scrolls: moreToTheRight },
  right: { closing: (dx, dy) => dx > Math.abs(dy), scrolls: moreToTheLeft },
}

/** Whether the sheet takes a drag that started on `target` and moved by `dx`, `dy`. */
function sheetTakesDrag({
  target,
  sheet,
  edge,
  dx,
  dy,
}: {
  target: Element
  sheet: Element
  edge: DrawerEdge
  dx: number
  dy: number
}): boolean {
  if (target.closest('[data-vaul-no-drag]')) return false
  // A sheet below its highest stop rises with a swipe up before its list scrolls.
  if (edge === 'bottom' && sheet.hasAttribute('data-can-rise') && -dy > Math.abs(dx)) return true
  const rule = EDGES[edge]
  if (!rule.closing(dx, dy)) return false
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (rule.scrolls(element)) return false
    if (element === sheet) break
  }
  return true
}

/**
 * vaul moves a sheet on pointer events, and the browser cancels those the moment it starts a
 * native scroll: a drag that begins on a list would scroll the list (or nothing, at its top)
 * and never reach vaul. This gate decides once per touch, after a few pixels, who owns it: a
 * drag toward closing from a list at its start belongs to the sheet, so its moves are kept from
 * the browser (`preventDefault`) and vaul follows the finger; anything else (a scroll, a
 * sideways swipe on chips, a field) is left to the browser. vaul's `shouldDrag` applies the same
 * test to the pointer events, so the two agree.
 */
export function useSheetGestures(element: HTMLElement | null, edge: DrawerEdge): void {
  useEffect(() => {
    if (!element) return undefined
    let start: { x: number; y: number; target: Element } | null = null
    let owned: boolean | null = null
    const begin = (event: TouchEvent): void => {
      const touch = event.touches[0]
      const single = event.touches.length === 1 && touch && event.target instanceof Element
      start = single ? { x: touch.clientX, y: touch.clientY, target: event.target } : null
      owned = null
    }
    const move = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (!start || !touch) return
      if (owned === null) {
        const dx = touch.clientX - start.x
        const dy = touch.clientY - start.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE_PX) return
        owned = sheetTakesDrag({ target: start.target, sheet: element, edge, dx, dy })
      }
      if (owned && event.cancelable) event.preventDefault()
    }
    const end = (): void => {
      start = null
      owned = null
    }
    element.addEventListener('touchstart', begin, { passive: true })
    element.addEventListener('touchmove', move, { passive: false })
    element.addEventListener('touchend', end, { passive: true })
    element.addEventListener('touchcancel', end, { passive: true })
    return () => {
      element.removeEventListener('touchstart', begin)
      element.removeEventListener('touchmove', move)
      element.removeEventListener('touchend', end)
      element.removeEventListener('touchcancel', end)
    }
  }, [element, edge])
}

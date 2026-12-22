/**
 * Who owns a finger's drag over a sheet from the bottom: the sheet when it closes it (or raises it
 * below its highest stop), the list when it scrolls. Decided once per touch, after a few pixels, so
 * the sheet and the list never both move under one finger.
 */

/** A finger moves less than this before the gate decides who owns the gesture. */
export const DECIDE_PX = 4

/** Scrolled away from its top: a drag down scrolls it back first. */
const scrolledDown = (element: Element): boolean => element.scrollTop > 0

/**
 * Whether the sheet takes a drag that started on `target` and moved by `dx`, `dy`: never from a
 * part that asks to keep its drags (`data-vaul-no-drag`, a field's range); up while the sheet can
 * rise (`data-can-rise`); down when nothing between the finger and the sheet is scrolled away
 * from its top.
 */
export function sheetTakesDrag(deps: {
  readonly target: Element
  readonly sheet: Element
  readonly dx: number
  readonly dy: number
}): boolean {
  const { target, sheet, dx, dy } = deps
  if (target.closest('[data-vaul-no-drag]')) return false
  if (sheet.hasAttribute('data-can-rise') && -dy > Math.abs(dx)) return true
  if (!(dy > Math.abs(dx))) return false
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (scrolledDown(element)) return false
    if (element === sheet) break
  }
  return true
}

/** How much a box must hide to count as cut short: less is a row's rounding, not a hidden row. */
const CUT_PX = 16

/** A box that scrolls along its height and holds more than it shows. */
const cutShort = (element: Element): boolean => {
  const view = element.ownerDocument.defaultView
  const overflow = view ? view.getComputedStyle(element).overflowY : ''
  const scrolls = overflow === 'auto' || overflow === 'scroll'
  return scrolls && element.scrollHeight - element.clientHeight > CUT_PX
}

/**
 * Whether a sheet that takes the height of what it holds shows less than it holds: a list inside
 * it is cut short and scrolls. Such a sheet may rise to the whole screen; one that shows all it
 * holds has nothing to rise for.
 */
export function holdsMore(sheet: Element): boolean {
  return Array.from(sheet.querySelectorAll('*')).some(cutShort)
}

/** The library's own mark on a sheet's element. */
const SHEET = '[data-vaul-drawer]'

/**
 * Keeps from the sheet around `part` the moves of a finger that are the part's own (`mine`), or not
 * yet anyone's: the sheet's library reads the pointer beside the touch, so a swipe across the part
 * would drag the sheet up and down with it. Outside a sheet nothing is kept: a file held and
 * dragged out of the drawer's pages is followed by those moves. Gives back the unlisten.
 */
export function keepFromSheet(part: Node, mine: () => boolean): () => void {
  const keep = (event: Event): void => {
    if (mine() && part instanceof Element && part.closest(SHEET)) event.stopPropagation()
  }
  part.addEventListener('pointermove', keep, { passive: true })
  return () => part.removeEventListener('pointermove', keep)
}

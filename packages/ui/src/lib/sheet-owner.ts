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

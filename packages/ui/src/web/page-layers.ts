/**
 * What the ui has over a web page (TERM-173). A native view lies over everything the ui draws, so
 * where the platform can cut a page (`WebPages.over`) each thing over it gets an opening of its own
 * shape and the page stays in sight round it: the note at its element and the comments' bar, a
 * toast, a menu, a dialog. While a menu or a dialog waits no press is the page's, so one beside it
 * closes it as anywhere else; a dialog dims the page as its veil dims the rest.
 */
import type { PageCut, PageUnder } from './web-pages.ts'

const MODAL = '[aria-modal="true"]'

/** What waits for its answer: the ui's dialogs and sheets, its menus and lists. */
export const WAITS =
  '[aria-modal="true"]:not([inert]), [role="menu"], [role="listbox"], [role="dialog"], .lx-popover'

/** What stands over a page with the page still in use. */
const BESIDE = '.lx-toast, [data-lx-over]'

/** Whether two rectangles share any area. */
const meet = (a: DOMRect, b: DOMRect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** Whether modal `layer` lies under the one that holds the slot: each rises over those before it. */
const under = (layer: Element, holder: Element | null): boolean =>
  holder !== null &&
  layer.matches(MODAL) &&
  (layer.compareDocumentPosition(holder) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

/** The layers of `kind` over `slot`, neither inside it nor holding it. */
export function layersOver(slot: Element, kind: string): readonly Element[] {
  const own = slot.getBoundingClientRect()
  const holder = slot.closest(MODAL)
  return [...document.querySelectorAll(kind)].filter(
    (layer) =>
      !slot.contains(layer) &&
      !layer.contains(slot) &&
      !under(layer, holder) &&
      meet(layer.getBoundingClientRect(), own),
  )
}

/** The whole shape a layer is drawn in: a list is a part of its popover, or of its dialog. */
const shapeOf = (layer: Element): Element =>
  layer.closest('.lx-popover') ?? layer.closest(MODAL) ?? layer

/** The hairline round what floats, which its shadow draws outside its box. */
const HAIR = 1

function cutOf(shape: Element): PageCut {
  const { x, y, width, height } = shape.getBoundingClientRect()
  const radius = Number.parseFloat(getComputedStyle(shape).borderTopLeftRadius) || 0
  const hair = shape.matches('.lx-popover') ? HAIR : 0
  return {
    x: x - hair,
    y: y - hair,
    width: width + 2 * hair,
    height: height + 2 * hair,
    radius: radius + hair,
  }
}

/** What the page under them is to leave, and how it stands meanwhile. */
export function pageUnder(slot: Element): PageUnder {
  const waits = new Set(layersOver(slot, WAITS).map(shapeOf))
  const shapes = new Set([...waits, ...layersOver(slot, BESIDE)])
  return {
    cuts: [...shapes].map(cutOf),
    still: waits.size > 0,
    dim: [...waits].some((shape) => shape.matches(MODAL)),
  }
}

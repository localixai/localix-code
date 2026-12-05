/**
 * Where the model picker sits, fixed once when it opens so nothing it does moves it: 320 pixels
 * wide (less in a page narrower than that and its margins), 440 high (less in a short page, never
 * taller than the room above the trigger), its left edge on the composer's, kept inside the page,
 * its bottom 6 pixels above the trigger (`model-picker.css`). On a touch screen (`touch`) it is
 * as wide as the composer and up to three quarters of the page high, so a finger reaches every
 * row. Pure: the boxes are measured by the caller.
 */
import type { PanelPlace } from '../../controls/popover.tsx'

interface Box {
  readonly left: number
  readonly right: number
  readonly top: number
}

export interface PlaceInput {
  /** The trigger's box; the panel is placed relative to it. */
  readonly trigger: Box
  /** The composer's box: the panel's left edge lines up with it. */
  readonly composer: Box
  /** The page's box (the app's own, a narrower frame on the dev page). */
  readonly page: Box
  readonly pageHeight: number
  /** A touch screen: the panel takes the composer's width and more of the page's height. */
  readonly touch?: boolean
}

const WIDTH = 320
const HEIGHT = 440
/** The margin kept from the page's edges, and the room left above in a short page. */
const EDGE = 8
const SHORT_PAGE = 120
const GAP = 6

export function panelPlace(input: PlaceInput): PanelPlace {
  const { trigger, composer, page, pageHeight, touch = false } = input
  const room = page.right - page.left - 2 * EDGE
  const width = Math.max(
    0,
    touch ? Math.min(composer.right - composer.left, room) : Math.min(WIDTH, room),
  )
  const above = trigger.top - GAP - EDGE
  const tallest = touch ? Math.round(pageHeight * 0.75) : HEIGHT
  const height = Math.max(0, Math.min(tallest, pageHeight - SHORT_PAGE, above))
  const lowest = page.left + EDGE
  const highest = page.right - EDGE - width
  const left = Math.min(Math.max(composer.left, lowest), Math.max(lowest, highest))
  return { left: left - trigger.left, width, height }
}

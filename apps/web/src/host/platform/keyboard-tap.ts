/**
 * The tap that brings up a keyboard laid over the page (Safari on an iPhone or iPad). The browser
 * focuses a tapped field itself and slides the whole page up to show it, while the page is made as
 * tall as what is left of the screen: the two together throw the chat about. Here the field takes
 * the focus as the finger lifts, with no scroll, before the browser's own; the caret still goes
 * where the finger was, by the click that follows.
 */

/** How far a finger may wander and how long it may stay for its touch to be a tap: longer is the
 *  system's own hold, which picks a word. */
const TAP_PX = 10
export const TAP_MS = 400

/** The fields that bring up a keyboard: an input's kinds that are typed in, by leaving the rest out. */
const NOT_TYPED = [
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]
const FIELD = [
  `input:not([readonly], [disabled], ${NOT_TYPED.map((kind) => `[type="${kind}"]`).join(', ')})`,
  'textarea:not([readonly], [disabled])',
  '[contenteditable="true"]',
].join(', ')

/** What has a press of its own inside a field: a chip, a link. */
const PRESSED = 'button, a, [contenteditable="false"]'

/** Whether the browser lays its keyboard over the page: iOS alone, which alone has this property. */
export const keyboardLiesOver = (): boolean =>
  typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none')

/** Focuses the field tapped in `page`, with no scroll; what it returns stops it. */
export function focusOnTap(page: Document): () => void {
  let from: { readonly x: number; readonly y: number; readonly at: number } | null = null
  const begin = (event: TouchEvent): void => {
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    from = touch ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp } : null
  }
  const end = (event: TouchEvent): void => {
    const start = from
    const touch = event.changedTouches[0]
    from = null
    if (!start || !touch || event.defaultPrevented) return
    if (event.timeStamp - start.at > TAP_MS) return
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > TAP_PX) return
    const on = event.target as Element | null
    const field = on?.closest<HTMLElement>(FIELD)
    const pressed = on?.closest(PRESSED)
    if (!field || field === page.activeElement || (pressed && field.contains(pressed))) return
    field.focus({ preventScroll: true })
  }
  page.addEventListener('touchstart', begin, { passive: true })
  page.addEventListener('touchend', end)
  return () => {
    page.removeEventListener('touchstart', begin)
    page.removeEventListener('touchend', end)
  }
}

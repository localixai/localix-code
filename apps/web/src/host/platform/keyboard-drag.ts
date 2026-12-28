/**
 * A finger dragged while a keyboard is laid over the page (Safari on an iPhone or iPad). There the
 * browser lets a drag pull the whole page up from over the keyboard, though the page fits what is
 * left and has nothing under it. So the page is held, unless what is under the finger scrolls that
 * way itself. It is settled at the finger's first move, as the browser settles what it scrolls.
 */
import { TAP_MS } from './keyboard-tap.ts'

/** How a page zoomed in reads: past the fraction a scale is off by. A drag there is a look round. */
const ZOOMED = 1.01

/** Whether `node` or what it lies in scrolls on as a finger moves by `dy`. */
function scrollsOn(node: Element | null, dy: number): boolean {
  for (let at = node; at !== null; at = at.parentElement) {
    const past = at.scrollHeight - at.clientHeight
    if (past < 1) continue
    const more = dy < 0 ? at.scrollTop < past - 1 : at.scrollTop > 0
    const view = at.ownerDocument.defaultView
    if (more && /auto|scroll/.test(view?.getComputedStyle(at).overflowY ?? '')) return true
  }
  return false
}

/** Holds `page` under a drag while the keyboard is up; what it returns stops it. */
export function holdPage(page: Document): () => void {
  let from: { readonly x: number; readonly y: number; readonly at: number } | null = null
  let held: boolean | null = null
  const begin = (event: TouchEvent): void => {
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    from = touch ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp } : null
    held = null
  }
  const settle = (event: TouchEvent): boolean => {
    const touch = event.touches[0]
    if (!from || !touch || event.touches.length > 1) return false
    if (!page.documentElement.hasAttribute('data-keyboard')) return false
    if ((page.defaultView?.visualViewport?.scale ?? 1) > ZOOMED) return false
    // A finger held first moves the caret or a selection: the system's own.
    if (event.timeStamp - from.at > TAP_MS) return false
    const dy = touch.clientY - from.y
    if (Math.abs(touch.clientX - from.x) > Math.abs(dy)) return false
    return !scrollsOn(event.target as Element | null, dy)
  }
  const move = (event: TouchEvent): void => {
    held ??= settle(event)
    if (held && event.cancelable) event.preventDefault()
  }
  page.addEventListener('touchstart', begin, { passive: true })
  page.addEventListener('touchmove', move, { passive: false })
  return () => {
    page.removeEventListener('touchstart', begin)
    page.removeEventListener('touchmove', move)
  }
}

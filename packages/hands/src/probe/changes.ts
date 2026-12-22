/**
 * Whether this document is being replaced (`leaving`): a link, a form or a script started a
 * navigation.
 */
import { isElement } from './seen'

// Whether this document is being replaced: a link, a form or a script started a navigation of
// the main frame. Seen here first; the native side only hears of it once the server answers.
export let leaving = false

/** An action starts: a document it replaces is noticed from here (network.ts, `begin`). */
export const stay = (): void => {
  leaving = false
}

/** Whether a link's or a form's `target` is another window than this one. */
const elsewhere = (target: string): boolean => !/^(_self|_top|_parent)?$/i.test(target)

/** The document watched from now on. */
export function watchLeaving(): void {
  addEventListener(
    'beforeunload',
    () => {
      leaving = true
    },
    { capture: true },
  )
  window.navigation?.addEventListener('navigate', (event) => {
    if (!event.destination?.sameDocument && !event.hashChange && !event.downloadRequest)
      leaving = true
  })
  // Known at the moment of the action, before any of the above: a link click or a form submit
  // the page did not cancel will replace the document, but for one to a window of its own.
  // Listening on window, registered first, these run after the page's own handlers.
  addEventListener('click', (event) => {
    const link = isElement(event.target)
      ? event.target.closest<HTMLAnchorElement>('a[href]')
      : undefined
    if (!link || event.defaultPrevented || link.hasAttribute('download') || elsewhere(link.target))
      return
    const to = new URL(link.href, location.href)
    if (!/^https?:$/.test(to.protocol)) return
    if (to.href.split('#')[0] !== location.href.split('#')[0]) leaving = true
  })
  addEventListener('submit', (event) => {
    const form = event.target
    const target = form instanceof HTMLFormElement ? form.target : ''
    if (!event.defaultPrevented && !elsewhere(target)) leaving = true
  })
}

/**
 * What changed in this document since the probe started: how many times its words or nodes
 * changed (`revision`), and whether it is being replaced (`leaving`).
 */
import { isElement } from './seen'

// How many times the document's words or nodes changed, anywhere: an action that changed only
// what is out of sight (a counter scrolled above, a message shown again in the same words)
// changed something. Attributes are left out: an animation changes them all the time.
export let revision = 0
// Whether this document is being replaced: a link, a form or a script started a navigation of
// the main frame. Seen here first; the native side only hears of it once the server answers.
export let leaving = false

/** An action starts: a document it replaces is noticed from here (network.ts, `begin`). */
export const stay = (): void => {
  leaving = false
}

/** The document watched from now on, for both. */
export function watchChanges(): void {
  new MutationObserver((records) => {
    revision += records.length
  }).observe(document, { subtree: true, childList: true, characterData: true })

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
  // the page did not cancel will replace the document (a new tab opens in this window, too).
  // Listening on window, registered first, these run after the page's own handlers.
  addEventListener('click', (event) => {
    const link = isElement(event.target)
      ? event.target.closest<HTMLAnchorElement>('a[href]')
      : undefined
    if (!link || event.defaultPrevented || link.hasAttribute('download')) return
    const to = new URL(link.href, location.href)
    if (!/^https?:$/.test(to.protocol)) return
    if (to.href.split('#')[0] !== location.href.split('#')[0]) leaving = true
  })
  addEventListener('submit', (event) => {
    if (!event.defaultPrevented) leaving = true
  })
}

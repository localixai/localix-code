/**
 * Whether the person is at the page: it is shown and has the keys. What they are not at is told
 * outside it (a notice of the system), or counts as unseen (a command that ends in a terminal).
 */

/** Whether the person is at the page now; never where there is no page. */
export function atPage(): boolean {
  if (typeof document === 'undefined' || document.hidden) return false
  return typeof document.hasFocus === 'function' ? document.hasFocus() : true
}

/** Calls `changed` whenever that may have changed; answers the stop. */
export function followAtPage(changed: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined
  window.addEventListener('focus', changed)
  window.addEventListener('blur', changed)
  document.addEventListener('visibilitychange', changed)
  return () => {
    window.removeEventListener('focus', changed)
    window.removeEventListener('blur', changed)
    document.removeEventListener('visibilitychange', changed)
  }
}

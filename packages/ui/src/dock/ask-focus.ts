/**
 * Where the keys go while a question stands: to the question itself, so it is answered with no
 * hand off the keyboard. A question takes them as it comes unless the person types somewhere; the
 * key that goes to the chat, and the window over other apps as it is given the keys, put them
 * there.
 */
/** The questions as they are drawn. */
export const ASKED = '.lx-ask'

/** Puts the keys on the question that stands in `root`; false, there is none. */
export function focusAsked(root: ParentNode | null | undefined): boolean {
  const asked = root?.querySelector<HTMLElement>(ASKED)
  if (!asked) return false
  // Already there, on one of its answers maybe: that stays the one Return gives.
  if (!asked.contains(document.activeElement)) asked.focus({ preventScroll: true })
  return true
}

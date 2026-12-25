/**
 * When a text field may take the caret unasked. With a keyboard at hand the chat puts the caret
 * where the next keys go (a picker's search, the field back after a card): typing is free. On a
 * touch screen the caret brings up a keyboard over half the screen, so there a field takes it
 * only from the person's own tap, and a picker opens with its list in full view.
 */

import { COARSE_QUERY, matches } from './screen.ts'

/** Whether the main pointer is a finger, where a caret opens a keyboard on screen. */
export function touchFirst(): boolean {
  return matches(COARSE_QUERY)
}

/** Puts the caret in `field` unless that would bring up a keyboard nobody asked for. */
export function offerCaret(field: HTMLElement | null | undefined): void {
  if (field && !touchFirst()) field.focus({ preventScroll: true })
}

/** What a person types in. */
const TYPING = 'textarea, input, select, [contenteditable="true"]'

/** Whether `target` is a field, or in one, that takes the keys. */
export function typingIn(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest(TYPING) !== null
}

/**
 * The same for words that come by themselves, some time after they were asked for: what the person
 * types into by then keeps the keyboard.
 */
export function offerCaretIfFree(field: HTMLElement | null | undefined): void {
  if (!typingIn(document.activeElement)) offerCaret(field)
}

const TYPED_IN = 'input, textarea, [contenteditable]'

/**
 * Gives the focus back to `node`, which had it before a surface over the page took it: a text field
 * as `offerCaret` does, anything else outright. Nothing when it has left the page meanwhile.
 */
export function giveBack(node: Element | null): void {
  if (!(node instanceof HTMLElement) || !node.isConnected) return
  if (node.matches(TYPED_IN)) offerCaret(node)
  else node.focus({ preventScroll: true })
}

/** Whether nothing on the page has the focus: what had it went, and nobody took it since. */
export const focusLost = (): boolean =>
  document.activeElement === null || document.activeElement === document.body

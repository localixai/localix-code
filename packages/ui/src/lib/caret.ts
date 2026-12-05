/**
 * When a text field may take the caret unasked. With a keyboard at hand the chat puts the caret
 * where the next keys go (a picker's search, the field back after a card): typing is free. On a
 * touch screen the caret brings up a keyboard over half the screen, so there a field takes it
 * only from the person's own tap, and a picker opens with its list in full view.
 */

/** Whether the main pointer is a finger, where a caret opens a keyboard on screen. */
export function touchFirst(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
}

/** Puts the caret in `field` unless that would bring up a keyboard nobody asked for. */
export function offerCaret(field: HTMLElement | null | undefined): void {
  if (field && !touchFirst()) field.focus({ preventScroll: true })
}

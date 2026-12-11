/**
 * A page for a test that types into a field and presses keys in it, set up as it is imported, and
 * the typing as a person's reaches a React field (`typeInto`).
 */
import { Window } from 'happy-dom'

export const page = new Window()

Object.assign(globalThis, {
  window: page,
  document: page.document,
  navigator: page.navigator,
  HTMLElement: page.HTMLElement,
  HTMLInputElement: page.HTMLInputElement,
  HTMLTextAreaElement: page.HTMLTextAreaElement,
  Element: page.Element,
  Node: page.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
})

/**
 * What a person types into `field`: focused first, as a person's keys reach only the field in
 * focus, then through the value's own setter, past the one React keeps.
 */
export function typeInto(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  field.focus()
  const proto = Object.getPrototypeOf(field) as object
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, text)
  field.dispatchEvent(new page.Event('input', { bubbles: true }) as unknown as Event)
  // The key let go, as after a person's typing: React finds a field's change by it where the page's
  // elements do not say they take `input` (this page's do not).
  field.dispatchEvent(new page.KeyboardEvent('keyup', { bubbles: true }) as unknown as Event)
}

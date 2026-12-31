/**
 * A page for a test file that types into a field and presses keys in it (`openPage`), and the
 * typing as a person's reaches a React field (`typeInto`). Each file opens its own page: one page
 * shared through this module's cache would be closed by the first file's end and left behind the
 * globals the files run between set, so the next file's events would reach a page React is not in.
 */
import { Window } from 'happy-dom'

import { stopRoute } from '../../src/workspace/window-router.ts'

/**
 * A new page, made the globals React and the test draw into; the file closes it at its end. The
 * window's place is the module's own, shared by every file of one run: a file starts at no place,
 * whatever the file before it left open (Settings on a section, a machine's page), in whichever
 * order the system lists the files. It draws no frame of a system's own animation: one that is
 * stopped there is refused as an error, so what moves goes by the script's clock alone.
 */
export function openPage(): Window {
  stopRoute()
  const page = new Window()
  Reflect.deleteProperty(page.Element.prototype, 'animate')
  Object.assign(globalThis, {
    window: page,
    Window,
    document: page.document,
    navigator: page.navigator,
    HTMLElement: page.HTMLElement,
    HTMLInputElement: page.HTMLInputElement,
    HTMLTextAreaElement: page.HTMLTextAreaElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    KeyboardEvent: page.KeyboardEvent,
    ResizeObserver: page.ResizeObserver,
    IntersectionObserver: page.IntersectionObserver,
    MutationObserver: page.MutationObserver,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  return page
}

/**
 * What a person types into `field`: focused first, as a person's keys reach only the field in
 * focus, then through the value's own setter, past the one React keeps.
 */
export function typeInto(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const page = field.ownerDocument.defaultView as unknown as Window
  field.focus()
  const proto = Object.getPrototypeOf(field) as object
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, text)
  field.dispatchEvent(new page.Event('input', { bubbles: true }) as unknown as Event)
  // The key let go, as after a person's typing: React finds a field's change by it where the page's
  // elements do not say they take `input` (this page's do not).
  field.dispatchEvent(new page.KeyboardEvent('keyup', { bubbles: true }) as unknown as Event)
}

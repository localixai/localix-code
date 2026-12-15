/**
 * What a person can see of an element: whether it is drawn, where its box is against the
 * viewport, what is on top at a point, and the walks across shadow roots the snapshot, the
 * outline and the actions share.
 */

/** An element as the probe reads it: any element, with the members of a form control or an
 *  editable element, which another kind lacks (they read as undefined there). The probe reads
 *  them on whatever element a page has, in this window or a same-origin frame's. */
export interface Loose extends Element {
  readonly type?: string
  value?: string
  readonly readOnly?: boolean
  readonly checked?: boolean
  readonly required?: boolean
  readonly disabled?: boolean
  readonly labels?: NodeListOf<HTMLLabelElement> | null
  readonly form?: HTMLFormElement | null
  readonly selectedOptions?: HTMLCollectionOf<HTMLOptionElement>
  readonly options?: HTMLOptionsCollection
  readonly isContentEditable?: boolean
  readonly tabIndex?: number
  readonly innerText?: string
  readonly control?: HTMLElement | null
  readonly validity?: ValidityState
  readonly validationMessage?: string
  readonly contentDocument?: Document | null
  readonly selectionStart?: number | null
  readonly selectionEnd?: number | null
  readonly style?: CSSStyleDeclaration
  focus?(options?: FocusOptions): void
  select?(): void
  setSelectionRange?(start: number | null, end: number | null): void
}

/** The kinds of field the probe tells apart, by the DOM's own `type` word: a union, so a word
 *  the probe asks about is one the DOM has. */
export type InputType =
  | 'button'
  | 'checkbox'
  | 'date'
  | 'file'
  | 'hidden'
  | 'password'
  | 'radio'
  | 'reset'
  | 'submit'

/** Whether `e`'s `type` is one of `types`; read by index, so a page's own array methods never
 *  answer for it. */
export function inputIs(e: Loose, ...types: readonly InputType[]): boolean {
  for (let i = 0; i < types.length; i++) if (types[i] === e.type) return true
  return false
}

/** A box in viewport pixels, as an element's or a range's rectangle has it. */
export interface Box {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
  readonly width: number
  readonly height: number
}

// Characters with no width (zero-width spaces and joiners, soft hyphens) that sites put inside
// words: a name read with them never matches the word as typed. Written as escapes in a string,
// which the bundle keeps as they are: in a pattern it would write the characters themselves.
export const UNSEEN = new RegExp('[\\u200B-\\u200D\\u2060\\uFEFF\\u00AD]', 'g')

/** Whether a node or an event's target is an element, from whichever window: `instanceof` holds
 *  only for this window's. */
export const isElement = (n: EventTarget | null | undefined): n is Loose =>
  !!n && 'nodeType' in n && n.nodeType === 1

/** The window an element's document is shown in; a document with none fails here, as reading
 *  its view's members would. */
export const viewOf = (e: Element): Window & typeof globalThis => {
  const view = e.ownerDocument.defaultView
  if (!view) throw new TypeError("the element's document is shown in no window")
  return view
}

// `checkVisibility` is Safari 17.4 and later: an older system WebKit gets the same test by hand.
const rendered = (e: Element, opacity: boolean): boolean => {
  if (typeof e.checkVisibility === 'function')
    return e.checkVisibility({ checkOpacity: opacity, checkVisibilityCSS: true })
  const view = viewOf(e)
  if (!e.getClientRects().length || view.getComputedStyle(e).visibility !== 'visible') return false
  for (let n: Element | null = opacity ? e : null; n; n = n.parentElement)
    if (view.getComputedStyle(n).opacity === '0') return false
  return true
}
// An element with `display: contents` (a framework's mount point) has no box, so
// checkVisibility() calls it hidden and its whole subtree with it: only its children can be.
const boxless = (e: Element): boolean => viewOf(e).getComputedStyle(e).display === 'contents'
// A transparent checkbox or radio is a styled control (its picture is a sibling), not a hidden one.
export const visible = (e: Loose): boolean =>
  !e.closest('[aria-hidden="true"],[inert]') &&
  (boxless(e) || rendered(e, !/^(checkbox|radio)$/.test(`${e.type}`)))
// A password field is offered for typing, but its value is never read back.
export const secret = (e: Loose): boolean => inputIs(e, 'file', 'hidden')

export const inViewport = (r: Box): boolean =>
  r.width > 0 &&
  r.height > 0 &&
  r.bottom > 0 &&
  r.right > 0 &&
  r.top < innerHeight &&
  r.left < innerWidth
// Up to one screen below the fold: a control there (a cookie banner's Accept, a form's Submit)
// is clicked directly, scrolled into view by the click, instead of costing a scroll first.
export const justBelow = (r: Box): boolean =>
  r.width > 0 &&
  r.height > 0 &&
  r.right > 0 &&
  r.left < innerWidth &&
  r.top >= innerHeight &&
  r.top < innerHeight * 2

export const DIALOG = 'dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"]'

// Every element under `root`, and under the open shadow roots inside it, each shadow tree right
// after its host: a consent dialog or a web component keeps its controls in one.
export function* deep(root: ParentNode): Generator<Loose> {
  for (const e of root.querySelectorAll<Loose>('*')) {
    yield e
    if (e.shadowRoot) yield* deep(e.shadowRoot)
  }
}
// `closest`, across shadow boundaries: up through each shadow tree's host.
export const closestDeep = (e: Element, selector: string): Element | null => {
  for (let n: Element | null | undefined = e; n; n = n.parentElement || hostOf(n))
    if (n.matches?.(selector)) return n
  return null
}
// `n.getRootNode?.().host`: the shadow host of the tree an element is in.
const hostOf = (n: Element): Element | undefined => {
  const root: Rooted = n.getRootNode?.()
  return root.host
}
// A tree's root: a document, or a shadow root, which has a host.
interface Rooted extends Node {
  readonly host?: Element
}

// The element on top at the point of `root` (a document), through open shadow roots.
export function topAt(root: Document, x: number, y: number): Loose | null {
  let top: Loose | null = root.elementFromPoint(x, y)
  while (top?.shadowRoot) {
    const deeper: Loose | null = top.shadowRoot.elementFromPoint(x, y)
    if (!deeper || deeper === top) break
    top = deeper
  }
  return top
}

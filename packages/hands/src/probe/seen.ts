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
// A transparent checkbox, radio or file field is a styled control (its picture is a sibling), not a
// hidden one.
export const visible = (e: Loose): boolean =>
  !e.closest('[aria-hidden="true"],[inert]') &&
  (boxless(e) || rendered(e, !/^(checkbox|radio|file)$/.test(`${e.type}`)))
/** A field whose value a page keeps for itself: never offered. */
export const secret = (e: Loose): boolean => inputIs(e, 'hidden')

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

/** A host's own way into a component's closed tree, which the page keeps from its scripts: Chrome
 *  gives its extension one (`chrome.dom`); a host with none leaves the closed ones closed. */
const SHADOWS = '__dloop_shadows'

// The plain elements a page may give a tree to; the host of one holds nothing of its own.
const HOSTS = /^(DIV|SPAN|SECTION|ARTICLE|MAIN|ASIDE|HEADER|FOOTER|NAV|P)$/

/** The shadow tree of `e`, open, or closed where the host opens it. */
export const shadowOf = (e: Element): ShadowRoot | null => {
  if (e.shadowRoot) return e.shadowRoot
  const open = window[SHADOWS]
  if (!open || (!e.tagName.includes('-') && (e.childElementCount > 0 || !HOSTS.test(e.tagName))))
    return null
  return open(e)
}

// Every element under `root`, and under the shadow roots inside it, each shadow tree right
// after its host: a consent dialog or a web component keeps its controls in one.
export function* deep(root: ParentNode): Generator<Loose> {
  for (const e of root.querySelectorAll<Loose>('*')) {
    yield e
    const tree = shadowOf(e)
    if (tree) yield* deep(tree)
  }
}

/** The element `n` is shown in: the slot it was given to, else its parent, else its tree's host. */
const above = (n: Element): Element | null | undefined =>
  n.assignedSlot ?? n.parentElement ?? hostOf(n)

/** Whether `inner` is `outer` or shown inside it, across shadow trees and slots. */
export const inside = (inner: Element, outer: Element): boolean => {
  for (let n: Element | null | undefined = inner; n; n = above(n)) if (n === outer) return true
  return false
}

const drawn = (e: Element): boolean => {
  const r = e.getBoundingClientRect()
  return r.width >= 1 && r.height >= 1
}

/** What stands for `e` on screen: itself, or, for a box with no size of its own, or none drawn at
 *  all, under a picture of one (a switch, a styled checkbox, a file field), its label, else what
 *  holds it. */
export const standing = (e: Loose): Loose => {
  if (!inputIs(e, 'checkbox', 'radio', 'file') || (drawn(e) && visible(e))) return e
  const label = [...(e.labels ?? [])].find((one) => drawn(one) && visible(one))
  if (label) return label
  return !visible(e) || !e.parentElement || !drawn(e.parentElement) ? e : e.parentElement
}

/** Whether a person can see `e`, or what stands for it. */
export const present = (e: Loose): boolean => {
  const shell = standing(e)
  return visible(shell)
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

// The element on top at the point of `root` (a document), through its shadow roots.
export function topAt(root: Document, x: number, y: number): Loose | null {
  let top: Loose | null = root.elementFromPoint(x, y)
  for (let tree = top && shadowOf(top); top && tree; tree = shadowOf(top)) {
    const deeper: Loose | null = tree.elementFromPoint(x, y)
    if (!deeper || deeper === top) break
    top = deeper
  }
  return top
}

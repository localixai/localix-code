/**
 * The controls of a page as a person knows them: which elements are controls, the role and the
 * name each goes by, its value and states, and the ones a snapshot offers, in its order.
 */
import { type Frame, shifted } from './frames'
import {
  type Box,
  deep,
  inputIs,
  inViewport,
  justBelow,
  type Loose,
  present,
  secret,
  standing,
  viewOf,
} from './seen'
import { nameOf } from './names'
import { ROLES, SELECTOR } from './roles'
import { textOf } from './start'
import { invalidOf } from './told'

export const MAX_ELEMENTS = 250

// A control a page made from a plain element: a `<p class="level">` or a `<div>` whose click
// handler was added by script shows a pointer cursor; an `onclick` or a `tabindex` says so too.
// Only the outermost of a pointer group (its children inherit the cursor), and never one that
// holds a real control or another such control (a game's focusable frame around its levels):
// those are offered instead.
const PLAIN = /^(BODY|HTML|SVG|PATH|IFRAME|FRAME|CANVAS|VIDEO|SCRIPT|STYLE|LABEL|OPTION)$/i
const pointer = (e: Element): boolean => viewOf(e).getComputedStyle(e).cursor === 'pointer'
// Whether the element's parent shows the pointer, which its children inherit.
const pointerAbove = (e: Element): boolean => {
  const parent = e.parentElement
  return !!parent && pointer(parent)
}
// A `tabindex` that puts an element in the order of the Tab key (an element with none reads -1).
const tabbable = (e: Loose): boolean => e.hasAttribute('tabindex') && (e.tabIndex ?? -1) >= 0
const custom = (e: Loose): boolean => {
  if (PLAIN.test(e.tagName) || e.matches(SELECTOR) || e.closest('label')) return false
  const marked = e.hasAttribute('onclick') || tabbable(e) || e.getAttribute('draggable') === 'true'
  if (!marked && !(pointer(e) && !pointerAbove(e))) return false
  if (e.querySelector(SELECTOR)) return false
  const inner = [...e.querySelectorAll<Loose>('[onclick],[tabindex]')].concat(
    [...e.querySelectorAll<Loose>('*')].slice(0, 2000),
  )
  return !inner.some(
    (d) => d.hasAttribute('onclick') || tabbable(d) || (pointer(d) && !pointerAbove(d)),
  )
}
export const isControl = (e: Loose): boolean => e.matches(SELECTOR) || custom(e)

// The role of the browser's own controls that go by one role each.
const TAG_ROLES: { readonly [tag: string]: string | undefined } = {
  BUTTON: 'button',
  SUMMARY: 'button',
  A: 'link',
  SELECT: 'combobox',
  TEXTAREA: 'textbox',
}

// The role of an input by its type; any other type is a text box.
const INPUT_ROLES: { readonly [type: string]: string | null | undefined } = {
  __proto__: null,
  checkbox: 'checkbox',
  radio: 'radio',
  button: 'button',
  submit: 'button',
  reset: 'button',
  image: 'button',
  search: 'searchbox',
  number: 'spinbutton',
  range: 'slider',
  file: 'file',
}

/** The role a control goes by; none for what is no control, or for one that takes no act. */
export const roleOf = (e: Loose): string | null => {
  const listed = e.matches(SELECTOR)
  if (!listed && !custom(e)) return null
  const explicit = e.getAttribute('role')
  if (explicit !== null && ROLES.includes(explicit)) return explicit
  const tag = e.tagName
  const own = TAG_ROLES[tag]
  if (own !== undefined) return own
  if (e.isContentEditable) return 'textbox'
  if (tag !== 'INPUT') {
    if (listed) return null
    return e.getAttribute('draggable') === 'true' ? 'draggable' : 'button'
  }
  return INPUT_ROLES[e.type ?? ''] ?? 'textbox'
}

/** A dropdown's options; none on an element that only calls itself a SELECT. */
export const optionsOf = (e: Loose): HTMLOptionElement[] => [...(e.options ?? [])]

export const valueOf = (e: Loose, role: string): string => {
  if (inputIs(e, 'password')) return e.value ? '••••••' : ''
  if (inputIs(e, 'checkbox', 'radio')) return ''
  if (e.tagName === 'SELECT') return [...(e.selectedOptions ?? [])].map((o) => o.label).join(', ')
  if ('value' in e && e.tagName !== 'BUTTON' && e.tagName !== 'LI') {
    // Text on a field, a number on a meter or a progress bar.
    const held: unknown = e.value
    return textOf(held)
  }
  if (e.isContentEditable || role === 'combobox') return (e.innerText || '').trim().slice(0, 120)
  return ''
}

export const statesOf = (e: Loose): string[] => {
  const states: string[] = []
  if (e.matches(':disabled') || e.closest('[aria-disabled="true"]')) states.push('disabled')
  const expanded = e.getAttribute('aria-expanded')
  if (expanded) states.push(expanded === 'true' ? 'expanded' : 'collapsed')
  if (e.checked === true || e.getAttribute('aria-checked') === 'true') states.push('checked')
  if (e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-current'))
    states.push('selected')
  if (e.required || e.getAttribute('aria-required') === 'true') states.push('required')
  if (e.readOnly || e.getAttribute('aria-readonly') === 'true') states.push('readonly')
  const invalid = invalidOf(e)
  if (invalid !== null) states.push(invalid ? `invalid: ${invalid}` : 'invalid')
  return states
}

/** A control a snapshot offers: the element, its role, its box in the top window, and the frame
 *  it is in (null for the page's own). */
export interface Offer {
  readonly e: Loose
  readonly role: string
  readonly box: Box
  readonly at: Frame | null
}

// Whether a box in a frame's own viewport is outside it: only what the frame shows is offered.
const outside = (own: Box, frame: Element): boolean =>
  own.bottom <= 0 ||
  own.right <= 0 ||
  own.top >= frame.clientHeight ||
  own.left >= frame.clientWidth

/** Whether a box is on screen or just below it, where a snapshot offers controls. */
export const near = (box: Box): boolean => inViewport(box) || justBelow(box)

// The control `e` is, as a snapshot offers it, or null: a control a person can see, with a role, on
// screen or just below it, or anywhere in the page when the `whole` is asked; a grid cell that
// holds a button offers the button instead.
function offer(e: Loose, at: Frame | null, whole: boolean): Offer | null {
  // The cheap test first: most elements are far from the screen, and the others cost style reads.
  const own = standing(e).getBoundingClientRect()
  if (own.width <= 0 || own.height <= 0) return null
  // Inside a frame, only what its own viewport shows.
  if (at && !whole && outside(own, at.frame)) return null
  const box = shifted(own, at)
  if (!whole && !near(box)) return null
  if (secret(e) || !present(e)) return null
  const role = roleOf(e)
  if (!role) return null
  if (role === 'gridcell' && e.querySelector('button,[role="button"]')) return null
  return { e, role, box, at }
}

// The controls a snapshot offers, in its order: visible, with a role, on screen or just below
// it. An overlay frame first: it is what the page is about now, and the element cap must not
// cut it.
export function* offered(frames: Frame[], whole = false): Generator<Offer> {
  const top = { doc: document, frame: null }
  const docs = [...frames.filter((f) => f.overlay), top, ...frames.filter((f) => !f.overlay)]
  for (const place of docs)
    for (const e of deep(place.doc.body)) {
      const found = offer(e, place.frame ? place : null, whole)
      if (found) yield found
    }
}

/** What tells one of several like controls from the rest: the words of the row or the card it is
 *  in, less its own. */
export function rowOf(e: Loose): string {
  const row = e.closest<Loose>(
    'tr,li,[role="row"],[role="listitem"],[role="option"],article,[role="article"],fieldset',
  )
  const own = nameOf(e)
  return (row?.innerText ?? '')
    .split(/[\n\t]/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '' && line !== own)
    .join(' ')
    .slice(0, 80)
}

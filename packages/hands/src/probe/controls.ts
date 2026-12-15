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
  isElement,
  justBelow,
  type Loose,
  secret,
  UNSEEN,
  viewOf,
  visible,
} from './seen'
import { textOf } from './start'
import { invalidOf } from './told'

export const MAX_ELEMENTS = 250

const ROLES = [
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemradio',
  'menuitemcheckbox',
  'option',
  'gridcell',
  'combobox',
  'textbox',
  'searchbox',
  'spinbutton',
  'slider',
  'treeitem',
]
export const SELECTOR =
  'a[href],button,input,textarea,select,summary,[contenteditable="true"],' +
  ROLES.map((role) => `[role="${role}"]`).join(',')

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
  const marked = e.hasAttribute('onclick') || tabbable(e)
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
}

export const roleOf = (e: Loose): string | null => {
  const explicit = e.getAttribute('role')
  if (explicit !== null && ROLES.includes(explicit)) return explicit
  const tag = e.tagName
  if (tag === 'BUTTON' || tag === 'SUMMARY') return 'button'
  if (tag === 'A') return 'link'
  if (tag === 'SELECT') return 'combobox'
  if (tag === 'TEXTAREA' || e.isContentEditable) return 'textbox'
  if (tag !== 'INPUT') return custom(e) ? 'button' : null
  return INPUT_ROLES[e.type ?? ''] ?? 'textbox'
}

// The names an element is given for assistive tools: by the elements it names, its label
// attribute, its labels, or an input button's value (a <button>'s value is data for the form).
const givenName = (e: Loose, seen: Set<Element>): string =>
  (e.getAttribute('aria-labelledby') || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => nameOf(e.ownerDocument.getElementById(id), seen))
    .filter(Boolean)
    .join(' ') ||
  e.getAttribute('aria-label') ||
  [...(e.labels || [])]
    .map((label) => label.innerText.trim())
    .filter(Boolean)
    .join(' ') ||
  (e.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(e.type ?? '') ? e.value : '') ||
  ''

// The names an element shows of itself: its picture's words, its text (not a field's), its hint.
const shownName = (e: Loose): string =>
  e.getAttribute('alt') ||
  (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName) ? '' : (e.innerText || '').trim()) ||
  e.getAttribute('placeholder') ||
  e.getAttribute('title') ||
  e.getAttribute('name') ||
  ''

// Accessible name, in the order the spec uses.
export const nameOf = (e: Loose | null, seen = new Set<Element>()): string => {
  if (!e || seen.has(e)) return ''
  seen.add(e)
  const own = givenName(e, seen) || shownName(e)
  return own.replace(UNSEEN, '').replace(/\s+/g, ' ').trim().slice(0, 120)
}

// A nameless control (a row's checkbox, an icon button) is known by the text of its row.
// Or, for a bare checkbox followed by its words (`<input type=checkbox> checkbox 1<br>`), by the
// text right after it, else right before it.
// What a control is called: its own name, else the text of its row, or for a nameless control
// the page made (an icon in a <div>) the words of its id and class ("mute"): the text beside
// it is the page's content, not its name.
export const labelOf = (e: Loose): string =>
  nameOf(e) || (e.matches(SELECTOR) ? contextOf(e) : hintOf(e))
const hintOf = (e: Element): string =>
  `${e.id} ${typeof e.className === 'string' ? e.className : ''}`
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)

// The text beside a node, after it (`nextSibling`) or before it, up to the next control or break.
const beside = (node: Node, step: 'nextSibling' | 'previousSibling'): string => {
  for (let n = node[step]; n; n = n[step]) {
    if (isElement(n) && (n.matches(SELECTOR) || n.tagName === 'BR')) return ''
    const text = (n.textContent || '').replace(/\s+/g, ' ').trim()
    if (text) return text.slice(0, 80)
  }
  return ''
}

const contextOf = (e: Element): string => {
  const row = e.closest<Loose>('li,tr,[role="row"],[role="listitem"],label,fieldset')
  if (row) return (row.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  return beside(e, 'nextSibling') || beside(e, 'previousSibling')
}

// A calendar day reads "15" in every month a picker shows. Name it with its date when the page
// says it (data-iso, data-date, datetime), else with its month's heading: "15 (2026-11-15)".
const ISO = /\d{4}-\d{2}-\d{2}/
const MONTH = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i
// The date an element of a picker says it is, in an attribute.
const DATE_KEYS = ['data-iso', 'data-date', 'datetime', 'data-day', 'data-value']
const dateOf = (n: Loose): string | null => {
  for (const key of DATE_KEYS) {
    const date = n.getAttribute?.(key)?.match(ISO)
    if (date) return date[0]
  }
  return null
}
// A month's heading, where `n` is a picker's grid or table: its label, caption or first line.
const monthOf = (n: Loose): string | null => {
  const group = n.matches('[role="rowgroup"],[role="grid"],table')
  const heading =
    group &&
    (n.getAttribute('aria-label') ||
      '' ||
      n.querySelector<Loose>('caption,[role="heading"],h1,h2,h3,h4,h5,h6')?.innerText ||
      '' ||
      (n.innerText || '').split('\n')[0])
  return heading && MONTH.test(heading) && heading.length < 40 ? heading.trim() : null
}
export const dayOf = (e: Element, name: string): string => {
  if (!/^\s*\d{1,2}(\D|$)/.test(name) || name.length > 40) return name
  for (let n: Loose | null = e; n && n !== document.body; n = n.parentElement) {
    const date = dateOf(n)
    if (date) return `${name} (${date})`
    const month = monthOf(n)
    if (month) return `${name} (${month})`
  }
  return name
}

export const editableOf = (e: Loose, role: string): boolean | undefined =>
  !e.readOnly &&
  e.getAttribute('aria-readonly') !== 'true' &&
  (['textbox', 'searchbox', 'spinbutton'].includes(role) ||
    (role === 'combobox' && ['INPUT', 'TEXTAREA'].includes(e.tagName)) ||
    e.isContentEditable)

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

// The controls a snapshot offers, in its order: visible, with a role, on screen or just below
// it. An overlay frame first: it is what the page is about now, and the element cap must not
// cut it.
// Whether a box in a frame's own viewport is outside it: only what the frame shows is offered.
const outside = (own: Box, frame: Element): boolean =>
  own.bottom <= 0 ||
  own.right <= 0 ||
  own.top >= frame.clientHeight ||
  own.left >= frame.clientWidth

// The control `e` is, as a snapshot offers it, or null: on screen or just below it, a control,
// visible, with a role; a grid cell that holds a button offers the button instead.
function offer(e: Loose, at: Frame | null): Offer | null {
  // The cheap test first: most elements are far from the screen, and the others cost style reads.
  const own = e.getBoundingClientRect()
  // Inside a frame, only what its own viewport shows.
  if (at && outside(own, at.frame)) return null
  const box = shifted(own, at)
  if (!(inViewport(box) || justBelow(box))) return null
  if (!isControl(e) || secret(e) || !visible(e)) return null
  const role = roleOf(e)
  if (!role) return null
  if (role === 'gridcell' && e.querySelector('button,[role="button"]')) return null
  return { e, role, box, at }
}

// The controls a snapshot offers, in its order: visible, with a role, on screen or just below
// it. An overlay frame first: it is what the page is about now, and the element cap must not
// cut it.
export function* offered(frames: Frame[]): Generator<Offer> {
  const top = { doc: document, frame: null }
  const docs = [...frames.filter((f) => f.overlay), top, ...frames.filter((f) => !f.overlay)]
  for (const place of docs)
    for (const e of deep(place.doc.body)) {
      const found = offer(e, place.frame ? place : null)
      if (found) yield found
    }
}

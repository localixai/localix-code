/**
 * What a control is called, as a person would say it: the name it is given for assistive tools, the
 * words it shows, or, where it shows none, what stands beside it, what its icon is, or where it
 * leads; a calendar's day by its date.
 */
import { SELECTOR } from './roles'
import { isElement, type Loose, UNSEEN } from './seen'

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
    .map((label) => label.innerText.trim() || label.getAttribute('aria-label') || '')
    .filter(Boolean)
    .join(' ') ||
  (e.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(e.type ?? '') ? e.value : '') ||
  ''

// The words an element shows that were given to it through its component's slots, which its own
// text does not hold.
const slotted = (e: Element): string =>
  [...e.querySelectorAll('slot')]
    .flatMap((slot) => slot.assignedNodes({ flatten: true }))
    .map((n) => (isElement(n) ? (n.innerText ?? '') : (n.textContent ?? '')))
    .join(' ')
    .trim()

// The words of the picture in an element that shows none of its own.
const pictured = (e: Element): string =>
  e.querySelector('img[alt]:not([alt=""])')?.getAttribute('alt') ||
  e.querySelector('svg[aria-label]')?.getAttribute('aria-label') ||
  e.querySelector('svg title')?.textContent?.trim() ||
  ''

const FIELD = /^(INPUT|TEXTAREA|SELECT)$/

// The names an element shows of itself: its picture's words, its text (not a field's), its hint.
const shownName = (e: Loose): string =>
  e.getAttribute('alt') ||
  (FIELD.test(e.tagName) ? '' : (e.innerText || '').trim() || slotted(e) || pictured(e)) ||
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

// The words an icon goes by, where a page's own marks say them: a label or a title inside the
// control, or an icon set's class (`icon-trash`, `fa-pencil`, `lucide-x`).
const ICON =
  /(?:^|\s)(?:icon|fa|lucide|bi|mdi|octicon|codicon|glyphicon|ti|ri)-(?!(?:lg|sm|xs|fw|solid|regular|brands)\b)([a-z][a-z0-9-]*)/
const iconOf = (e: Element): string => {
  const said = e.querySelector('[title],[aria-label],[data-icon]')
  const words =
    said?.getAttribute('title') ||
    said?.getAttribute('aria-label') ||
    said?.getAttribute('data-icon')
  if (words) return words
  for (const one of [e, ...e.querySelectorAll('svg,i,span,use')]) {
    const at = one.getAttribute('href') || one.getAttribute('xlink:href') || ''
    const name =
      ICON.exec(one.getAttribute('class') ?? '')?.[1] ?? /#(?:icon-?)?([a-z][\w-]*)$/i.exec(at)?.[1]
    if (name) return `${name.replace(/[-_]+/g, ' ')} icon`
  }
  return ''
}

// What a page calls a control for its own use.
const hintOf = (e: Element): string =>
  (e.getAttribute('data-testid') || e.getAttribute('data-test') || e.id || shortClass(e))
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)

// One word of a class says what a thing is; a string of them how it looks.
const shortClass = (e: Element): string => {
  const words = (e.getAttribute('class') ?? '').trim().split(/\s+/)
  return words.length <= 2 ? words.join(' ') : ''
}

// Where a nameless link leads, by the last part of its address.
const leadsTo = (e: Element): string => {
  const at = e.getAttribute('href')
  if (!at || !URL.canParse(at, location.href)) return ''
  const last = new URL(at, location.href).pathname.split('/').filter(Boolean).at(-1)
  return last ? `to ${last.slice(0, 40)}` : 'to the first page'
}

/** What a control is called: its own name, else, for a field or a box, the words of its row or
 *  beside it; for one that is a picture alone, what its icon, the page's marks or its address say. */
export const labelOf = (e: Loose): string => {
  const own = nameOf(e)
  if (own) return own
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || e.isContentEditable) return contextOf(e)
  return iconOf(e) || hintOf(e) || leadsTo(e)
}

// The text beside a node, after it (`nextSibling`) or before it, up to the next control or break.
const beside = (node: Node, step: 'nextSibling' | 'previousSibling'): string => {
  for (let n = node[step]; n; n = n[step]) {
    if (isElement(n) && (n.matches(SELECTOR) || n.tagName === 'BR')) return ''
    const text = (n.textContent || '').replace(/\s+/g, ' ').trim()
    if (text) return text.slice(0, 80)
  }
  return ''
}

const contextOf = (e: Loose): string => {
  // A picture of a box in a label with no words of its own has them beside the label.
  const label = [...(e.labels ?? [])].find((one) => (one.innerText || '').trim() === '')
  const by = label ?? e
  const row = by.closest<Loose>('li,tr,[role="row"],[role="listitem"],label:not(:empty),fieldset')
  const words = (row && row !== label ? (row.innerText ?? '') : '').replace(/\s+/g, ' ').trim()
  return words.slice(0, 80) || beside(by, 'nextSibling') || beside(by, 'previousSibling')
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

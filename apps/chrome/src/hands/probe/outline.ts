/**
 * The view as an outline: landmarks, headings, the words each element says itself and every
 * control with its ref, indented by structure.
 */
import { dayOf, isControl, labelOf, roleOf, SELECTOR, statesOf, valueOf } from './controls'
import { type Offset, shifted } from './frames'
import { refOf } from './refind'
import { type Loose, secret, UNSEEN, visible } from './seen'

// The view as an outline, the way a person reads it: landmarks and headings, the words each
// element says itself (a cell, a list item, a score), and every control with its ref, indented by
// structure. What the element list cannot say: which question a radio answers, which result a
// price belongs to. Only what is on screen or the screen below it, at most MAX_OUTLINE nodes.
const MAX_OUTLINE = 400
// A control is known by a short name; content (a paragraph, a code block of results) says more.
const MAX_NAME = 200
const MAX_TEXT_NODE = 1500
// The desk shows the first 6000 characters of the whole outline (refs and indentation too, which
// are not counted here): more is not read.
const MAX_OUTLINE_CHARS = 6000
const LANDMARK_TAGS: { readonly [tag: string]: string | undefined } = {
  NAV: 'navigation',
  MAIN: 'main',
  HEADER: 'banner',
  FOOTER: 'contentinfo',
  ASIDE: 'complementary',
  FORM: 'form',
  DIALOG: 'dialog',
  TABLE: 'table',
  UL: 'list',
  OL: 'list',
}
const LANDMARK_ROLES =
  /^(navigation|main|banner|contentinfo|complementary|search|region|form|dialog|alertdialog|table|list)$/
// A control that holds the choices to act on: its options are walked, not folded into its name.
const CHOICES = /^(listbox|menu|menubar|grid|treegrid|tree|tablist|radiogroup)$/
const SKIP = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|HEAD|SVG|IFRAME|FRAME)$/i

// An element's own words; separators alone ("|", "( )") say nothing.
const ownText = (e: Element): string => {
  const text = [...e.childNodes]
    .filter((n) => n.nodeType === 3)
    .map((n) => n.textContent)
    .join(' ')
    .replace(UNSEEN, '')
    .replace(/\s+/g, ' ')
    .trim()
  return /[\p{L}\p{N}]/u.test(text) ? text : ''
}
const quoted = (text: string, limit = MAX_NAME): string => `"${text.slice(0, limit)}"`
const contentRole = (e: Element): string => {
  const tag = e.tagName
  if (/^H[1-6]$/.test(tag)) return `heading ${tag[1]}`
  if (tag === 'LI') return 'listitem'
  if (tag === 'TD' || tag === 'TH') return 'cell'
  if (tag === 'LABEL' || tag === 'LEGEND') return 'label'
  return 'text'
}

/** An outline being written: its lines, how many characters they hold, and the frame it is of. */
interface Draft {
  readonly lines: string[]
  chars: number
  readonly frame: Offset | null
}

// Whether the draft holds all an outline may.
const full = (d: Draft): boolean => d.lines.length >= MAX_OUTLINE || d.chars >= MAX_OUTLINE_CHARS

// Whether `e` is on screen or the screen below it.
const near = (d: Draft, e: Element): boolean => {
  const r = shifted(e.getBoundingClientRect(), d.frame)
  return (
    r.width > 0 &&
    r.height > 0 &&
    r.bottom > 0 &&
    r.right > 0 &&
    r.top < innerHeight * 2 &&
    r.left < innerWidth
  )
}

// One line at `depth`; whether there is room for more.
const emit = (d: Draft, depth: number, line: string): boolean => {
  d.lines.push(`${'  '.repeat(Math.min(depth, 12))}- ${line}`)
  d.chars += line.length
  return d.lines.length < MAX_OUTLINE && d.chars < MAX_OUTLINE_CHARS
}

// A control's line, with its ref; a control that holds choices has them under it.
function control(d: Draft, e: Loose, role: string, depth: number): void {
  if (!near(d, e)) return
  const name = dayOf(e, labelOf(e))
  const value = valueOf(e, role)
  const states = statesOf(e)
  const label = [
    role,
    name && quoted(name),
    value && `= ${quoted(value)}`,
    states.length && `[${states.join(', ')}]`,
  ]
    .filter(Boolean)
    .join(' ')
  if (!emit(d, depth, `${label} [ref=${refOf(e)}]`)) return
  if (!CHOICES.test(e.getAttribute('role') || '')) return
  for (const child of e.children) walk(d, child, depth + 1)
}

// A heading's line; one that holds a control (a result's title is often a link inside its
// heading) has its children under it, so the link keeps its ref.
function heading(d: Draft, e: Loose, depth: number): void {
  if (e.querySelector(SELECTOR)) {
    if (near(d, e)) emit(d, depth, contentRole(e))
    for (const child of e.children) walk(d, child, depth + 1)
    return
  }
  const text = (e.innerText || '').replace(UNSEEN, '').replace(/\s+/g, ' ').trim()
  if (text && near(d, e)) emit(d, depth, `${contentRole(e)} ${quoted(text)}`)
}

// Any other element: a landmark's line or its own words, then its children (or its shadow
// tree's) under it, or at its depth when it said nothing.
function content(d: Draft, e: Loose, depth: number): void {
  let next = depth
  const explicit = e.getAttribute('role') || ''
  const landmark = LANDMARK_ROLES.test(explicit) ? explicit : LANDMARK_TAGS[e.tagName]
  const text = ownText(e)
  if (landmark && near(d, e)) {
    const name = e.getAttribute('aria-label') || ''
    emit(d, depth, name ? `${landmark} ${quoted(name)}` : landmark)
    next = depth + 1
  } else if (text && near(d, e)) {
    emit(d, depth, `${contentRole(e)} ${quoted(text, MAX_TEXT_NODE)}`)
    next = depth + 1
  }
  for (const child of e.shadowRoot ? e.shadowRoot.children : e.children) walk(d, child, next)
}

function walk(d: Draft, e: Loose, depth: number): void {
  if (full(d) || SKIP.test(e.tagName) || !visible(e)) return
  const role = roleOf(e)
  if (role && isControl(e) && !secret(e)) return control(d, e, role, depth)
  if (/^H[1-6]$/.test(e.tagName) || e.getAttribute('role') === 'heading')
    return heading(d, e, depth)
  if (e.tagName === 'IMG') {
    const alt = (e.getAttribute('alt') || '').trim()
    if (alt && near(d, e)) emit(d, depth, `image ${quoted(alt)}`)
    return
  }
  content(d, e, depth)
}

export function outline(doc: Document = document, frame: Offset | null = null): string {
  if (!doc.body) return ''
  const d: Draft = { lines: [], chars: 0, frame }
  for (const child of doc.body.children) walk(d, child, 0)
  if (full(d)) d.lines.push('… (the outline stops here)')
  return d.lines.join('\n')
}

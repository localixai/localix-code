/**
 * The view as an outline, the way a person reads it: what lies over the page first, then landmarks
 * and headings, the words each element says itself (a cell, a list item, a score), and every
 * control with its ref, indented by structure. What the element list cannot say: which question a
 * radio answers, which result a price belongs to. Only what is on screen or the screen below it,
 * or, asked `within` a part of the page, all of that part.
 */
import { isControl, roleOf, statesOf, valueOf } from './controls'
import { dayOf, labelOf } from './names'
import { SELECTOR } from './roles'
import { folded, type Line, type Region } from './fold'
import { type Offset, shifted } from './frames'
import { layers } from './layers'
import { refOf } from './refind'
import { type Loose, present, secret, standing, UNSEEN, visible } from './seen'
import { ownText, type Row, rowOf, sentence, under } from './words'

/** The most elements an outline tells, before its long parts are told short. */
const MAX_LINES = 1500
// A control is known by a short name; content (a paragraph, a code block of results) says more.
const MAX_NAME = 200
const MAX_TEXT_NODE = 1500
/** The characters an outline is held to: a little under what is read of it (`reading.ts`). */
const MOST = 7400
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
  /^(navigation|main|banner|contentinfo|complementary|search|region|form|dialog|alertdialog|table|grid|list|listbox|menu|tree|tabpanel|tooltip)$/
// A control that holds the choices to act on: its options are walked, not folded into its name.
const CHOICES = /^(listbox|menu|menubar|grid|treegrid|tree|tablist|radiogroup)$/
const SKIP = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|HEAD|SVG)$/i
const isFrame = (e: Element): e is HTMLIFrameElement => /^I?FRAME$/.test(e.tagName)

const quoted = (text: string, limit = MAX_NAME): string => `"${text.slice(0, limit)}"`
const contentRole = (e: Element): string => {
  const tag = e.tagName
  if (/^H[1-6]$/.test(tag)) return `heading ${tag[1]}`
  if (tag === 'LI') return 'listitem'
  if (tag === 'TD' || tag === 'TH') return 'cell'
  if (tag === 'LABEL' || tag === 'LEGEND') return 'label'
  return 'text'
}

/** An outline being written: its lines and regions, the frame it is of, what is told already, and
 *  whether all of it is told, in sight or not. */
interface Draft {
  readonly lines: Line[]
  readonly regions: Region[]
  readonly frame: Offset | null
  readonly told: Set<Element>
  readonly whole: boolean
}

const full = (d: Draft): boolean => d.lines.length >= MAX_LINES

// Whether `e` is on screen or the screen below it.
const near = (d: Draft, e: Loose): boolean => {
  const r = shifted(standing(e).getBoundingClientRect(), d.frame)
  if (r.width <= 0 || r.height <= 0) return false
  return d.whole || (r.bottom > 0 && r.right > 0 && r.top < innerHeight * 2 && r.left < innerWidth)
}

const emit = (d: Draft, depth: number, text: string): void => {
  d.lines.push({ depth, text })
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
    value && value !== name && `= ${quoted(value)}`,
    states.length && `[${states.join(', ')}]`,
  ]
    .filter(Boolean)
    .join(' ')
  emit(d, depth, `${label} [ref=${refOf(e)}]`)
  if (!CHOICES.test(e.getAttribute('role') || '')) return
  for (const child of under(e)) walk(d, child, depth + 1)
}

// A heading's line; one that holds a control (a result's title is often a link inside its
// heading) has its children under it, so the link keeps its ref.
function heading(d: Draft, e: Loose, depth: number): void {
  if (e.querySelector(SELECTOR)) {
    if (near(d, e)) emit(d, depth, contentRole(e))
    for (const child of under(e)) walk(d, child, depth + 1)
    return
  }
  const text = (e.innerText || '').replace(UNSEEN, '').replace(/\s+/g, ' ').trim()
  if (text && near(d, e)) emit(d, depth, `${contentRole(e)} ${quoted(text)}`)
}

/** What marks a frame's line for a host that reads the frame itself: its place among the page's
 *  frames, which both sides of the frame know (`window.frames`). */
const FRAME_MARK = 'frame='

// A frame of another site, whose page only the host may read: its line, marked by its place. One
// of this site is read by this probe itself (`frames.ts`), after the page.
function frame(d: Draft, e: HTMLIFrameElement, depth: number): void {
  if (e.contentDocument || !near(d, e)) return
  const r = e.getBoundingClientRect()
  if (r.width < 60 || r.height < 24) return
  let place = -1
  for (let i = 0; i < window.length; i++) if (window[i] === e.contentWindow) place = i
  const name = e.title || e.getAttribute('aria-label') || e.name || ''
  emit(d, depth, `iframe ${name ? `${quoted(name)} ` : ''}[${FRAME_MARK}${place}]`)
}

const landmarkOf = (e: Element): string | undefined => {
  const explicit = e.getAttribute('role') || ''
  return LANDMARK_ROLES.test(explicit) ? explicit : LANDMARK_TAGS[e.tagName]
}

// A label says what its field is already called by.
const naming = (e: Loose): boolean =>
  e.tagName === 'LABEL' && !!e.control && present(e.control) && isControl(e.control)

// A landmark: its line, its own words and what is under it, one step in; nothing for an empty one.
function region(d: Draft, e: Loose, role: string, depth: number): void {
  const name = e.getAttribute('aria-label') || ''
  const from = d.lines.length
  emit(d, depth, name ? `${role} ${quoted(name)}` : role)
  const whole = sentence(e)
  const own = whole || ownText(e)
  if (own !== '') emit(d, depth + 1, `text ${quoted(own, MAX_TEXT_NODE)}`)
  if (whole === '') for (const child of under(e)) walk(d, child, depth + 1)
  if (d.lines.length === from + 1 && name === '') d.lines.pop()
  else d.regions.push({ e, role, from, to: d.lines.length })
}

// A table's row: its cells in one line, and the controls that line did not tell under it.
function tableRow(d: Draft, e: Loose, row: Row, depth: number): void {
  const says = row.text !== '' && near(d, e)
  if (says) {
    emit(d, depth, `row ${quoted(row.text, MAX_TEXT_NODE)}`)
    for (const link of row.links) d.told.add(link)
  }
  if (!row.whole) controlsIn(d, e, says ? depth + 1 : depth)
}

// Any other element: a landmark's line or its own words, then what is under it, at its depth when
// it said nothing.
function content(d: Draft, e: Loose, depth: number): void {
  const landmark = landmarkOf(e)
  if (landmark && near(d, e)) return region(d, e, landmark, depth)
  if (naming(e)) return controlsIn(d, e, depth)
  const row = rowOf(e)
  if (row !== null) return tableRow(d, e, row, depth)
  // What is out of view is not told, and its links take no refs.
  const seen = near(d, e)
  const whole = seen ? sentence(e) : ''
  const text = seen ? whole || ownText(e) : ''
  if (text !== '') emit(d, depth, `${contentRole(e)} ${quoted(text, MAX_TEXT_NODE)}`)
  if (whole) return
  for (const child of under(e)) walk(d, child, text === '' ? depth : depth + 1)
}

// The controls of a row that its line did not tell, or of a label that only names them.
function controlsIn(d: Draft, e: Loose, depth: number): void {
  for (const child of under(e)) {
    if (d.told.has(child)) continue
    const role = isControl(child) && visible(child) ? roleOf(child) : null
    if (role) control(d, child, role, depth)
    else controlsIn(d, child, depth)
  }
}

// What is not told at all: no content, told already, or out of a person's sight.
const passed = (d: Draft, e: Loose): boolean =>
  full(d) || SKIP.test(e.tagName) || d.told.has(e) || (!visible(e) && !present(e))

const isHeading = (e: Loose): boolean =>
  /^H[1-6]$/.test(e.tagName) || e.getAttribute('role') === 'heading'

function image(d: Draft, e: Loose, depth: number): void {
  const alt = (e.getAttribute('alt') || '').trim()
  if (alt && near(d, e)) emit(d, depth, `image ${quoted(alt)}`)
}

function walk(d: Draft, e: Loose, depth: number): void {
  if (passed(d, e)) return
  if (isFrame(e)) return frame(d, e, depth)
  const role = isControl(e) && !secret(e) ? roleOf(e) : null
  if (role) return control(d, e, role, depth)
  if (isHeading(e)) return heading(d, e, depth)
  if (e.tagName === 'IMG') return image(d, e, depth)
  content(d, e, depth)
}

const written = (d: Draft): string => {
  const lines = folded(d.lines, d.regions, MOST).map(
    ({ depth, text }) => `${'  '.repeat(Math.min(depth, 12))}- ${text}`,
  )
  if (full(d)) lines.push('… (the outline stops here)')
  return lines.join('\n')
}

const draft = (frameAt: Offset | null, whole = false): Draft => ({
  lines: [],
  regions: [],
  frame: frameAt,
  told: new Set(),
  whole,
})

/** The outline of `doc`, this page's, or a frame's at `frame`: what lies over the page first. */
export function outline(doc: Document = document, frameAt: Offset | null = null): string {
  if (!doc.body) return ''
  const d = draft(frameAt)
  if (doc === document) {
    for (const layer of layers()) {
      walk(d, layer, 0)
      d.told.add(layer)
    }
  }
  for (const child of doc.body.children) walk(d, child, 0)
  return written(d)
}

/** The outline of one part of the page, all of it. */
export function outlineOf(e: Loose): string {
  const d = draft(null, true)
  walk(d, e, 0)
  return written(d)
}

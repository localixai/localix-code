/**
 * The snapshot: what a person can see and use, each control under a ref an action names it by,
 * with the words on screen, the outline and whether the page is still working.
 */
import { revision } from './changes'
import {
  dayOf,
  editableOf,
  labelOf,
  MAX_ELEMENTS,
  type Offer,
  offered,
  optionsOf,
  statesOf,
  valueOf,
} from './controls'
import { type Offset, shifted, subframes } from './frames'
import { fetching } from './network'
import { outline } from './outline'
import { mark, nodes, refOf, epoch } from './refind'
import { closestDeep, DIALOG, inViewport, type Loose, UNSEEN, visible } from './seen'
import { quiet } from './told'

const MAX_TEXT = 3000

// Each form a name of its own (`f1`): Enter in a field sends the form its controls are in.
const formNames = new WeakMap<HTMLFormElement, string>()
let formCount = 0
function formOf(e: Loose): string | null {
  const form = e.form || e.closest?.('form')
  if (!form) return null
  const known = formNames.get(form)
  if (known !== undefined) return known
  const name = `f${++formCount}`
  formNames.set(form, name)
  return name
}

/** One control of a snapshot, its members in the order the reply writes them. */
interface Control {
  ref: string
  role: string
  name: string
  value?: string
  states?: string[]
  editable?: true
  dialog?: true
  form?: string
  options?: { value: string; label: string }[]
}

// One offered control as the snapshot writes it.
function controlOf({ e, role, box, at }: Offer): Control {
  const element: Control = { ref: refOf(e), role, name: dayOf(e, labelOf(e)) }
  const value = valueOf(e, role)
  if (value) element.value = value.slice(0, 200)
  const states = statesOf(e)
  if (!inViewport(box)) states.push('below')
  if (states.length) element.states = states
  if (editableOf(e, role)) element.editable = true
  if (closestDeep(e, DIALOG) || at?.overlay) element.dialog = true
  const form = formOf(e)
  if (form) element.form = form
  if (e.tagName === 'SELECT') {
    element.options = optionsOf(e)
      .filter((o) => !o.disabled)
      .slice(0, 50)
      .map((o) => ({ value: o.value, label: o.label }))
  }
  return element
}

export function snapshot() {
  if (!document.body) return null
  for (const [id, e] of nodes) if (!e.isConnected || !e.ownerDocument.defaultView) nodes.delete(id)
  const elements: Control[] = []
  const frames = subframes()
  for (const { frame } of frames) quiet(frame.contentWindow)
  for (const offer of offered(frames)) {
    elements.push(controlOf(offer))
    if (elements.length >= MAX_ELEMENTS) break
  }
  mark(elements)
  const text = [...frames.filter((f) => f.overlay).map((f) => visibleText(f.doc, f)), visibleText()]
    .join('\n')
    .slice(0, MAX_TEXT)
  return {
    epoch: epoch(),
    url: location.href.slice(0, 2000),
    title: document.title.slice(0, 200),
    text,
    // Overlay frames first (they cover the page), then the page, then the frames in its flow.
    outline: [
      ...frames.filter((f) => f.overlay).map((f) => outline(f.doc, f)),
      outline(),
      ...frames.filter((f) => !f.overlay).map((f) => outline(f.doc, f)),
    ]
      .filter(Boolean)
      .join('\n'),
    viewport: { w: innerWidth, h: innerHeight },
    scroll: { y: Math.round(scrollY), height: document.documentElement.scrollHeight },
    elements,
    busy: busy(text),
    revision,
  }
}

// Whether the page says it is still working: a document still parsing or fetching its own
// data (network.ts), a busy region, a progress bar, or words such as "Loading…" on screen.
// Whether an element `selector` matches is shown on screen.
const shown = (selector: string): boolean =>
  [...document.querySelectorAll(selector)].some(
    (e) => visible(e) && inViewport(e.getBoundingClientRect()),
  )

function busy(text: string): boolean {
  // Still parsing, or fetching its own data. Images, videos and ad frames still loading into a
  // parsed page are not content a call waits for.
  if (document.readyState === 'loading' || fetching()) return true
  return (
    shown('[aria-busy="true"],[role="progressbar"],progress') ||
    /\b(loading|please wait|searching)\b/i.test(text.slice(0, 2000))
  )
}

// The words a person can read in the viewport; off-screen bodies and footers stay out.
function visibleText(doc: Document = document, frame: Offset | null = null): string {
  const words: string[] = []
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const range = doc.createRange()
  let length = 0
  for (let node = walker.nextNode(); node && length < MAX_TEXT; node = walker.nextNode()) {
    const value = (node.textContent ?? '').replace(UNSEEN, '').replace(/\s+/g, ' ').trim()
    const parent = node.parentElement
    if (!value || !parent || parent.closest('script,style,noscript,template') || !visible(parent))
      continue
    range.selectNodeContents(node)
    if (!inViewport(shifted(range.getBoundingClientRect(), frame))) continue
    words.push(value)
    length += value.length + 1
  }
  return words.join('\n').slice(0, MAX_TEXT)
}

/**
 * The snapshot: what a person can see and use, as the agent reads it: the outline, each control
 * under a ref an action names it by, and those controls as a name finds one. A name is looked up
 * in the whole page, among its controls and what else just says it (a card, a row); a part of the
 * page is read `within` its ref.
 */
import { isControl, MAX_ELEMENTS, near, type Offer, offered, rowOf } from './controls'
import { dayOf, labelOf } from './names'
import { SELECTOR } from './roles'
import { subframes } from './frames'
import { outline, outlineOf } from './outline'
import { epoch, mark, nodeOf, nodes, refOf } from './refind'
import { pageOf, type Stand, standOf } from './scroll'
import { closestDeep, deep, DIALOG, visible } from './seen'
import { quiet } from './told'
import { ownText, sentence } from './words'

/** The most controls the whole page is looked through for. */
const MAX_WHOLE = 3000

export interface SnapshotArgs {
  /** A name to look up: the controls of the whole page, and what else says it, no outline. */
  readonly named?: string
  /** The ref of the one part of the page to read, all of it. */
  readonly within?: string
  readonly epoch?: string
}

/** One control of a snapshot, its members in the order the reply writes them. */
interface Control {
  ref: string
  role: string
  name: string
  dialog?: true
  /** It is further away than the screen below this one. */
  away?: true
  /** Where another control has the same name: the words of its row, and where a link leads. */
  of?: string
  to?: string
}

const controlOf = ({ e, role, at, box }: Offer): Control => ({
  ref: refOf(e),
  role,
  name: dayOf(e, labelOf(e)),
  ...(closestDeep(e, DIALOG) || at?.overlay ? { dialog: true } : {}),
  ...(near(box) ? {} : { away: true }),
})

function controls(whole: boolean): Control[] {
  const most = whole ? MAX_WHOLE : MAX_ELEMENTS
  const found: { control: Control; offer: Offer }[] = []
  const named = new Map<string, number>()
  for (const offer of offered(subframes(whole), whole)) {
    const control = controlOf(offer)
    found.push({ control, offer })
    named.set(control.name, (named.get(control.name) ?? 0) + 1)
    if (found.length >= most) break
  }
  for (const { control, offer } of found) {
    if ((named.get(control.name) ?? 0) < 2) continue
    const row = rowOf(offer.e)
    if (row !== '') control.of = row
    const to = offer.e.getAttribute('href')
    if (to !== null) control.to = to.slice(0, 200)
  }
  return found.map(({ control }) => control)
}

/** What is no control but says `name`, and nothing more: the innermost of each. */
function saying(name: string): Control[] {
  const wanted = name.replace(/\s+/g, ' ').trim().toLowerCase()
  const found: Control[] = []
  if (wanted === '') return found
  for (const e of deep(document.body)) {
    const text = ownText(e) || sentence(e)
    if (text.toLowerCase() !== wanted || !visible(e) || isControl(e)) continue
    // Of one inside another that say the same, the inner one.
    const last = found.at(-1)
    if (last && nodeOf(last.ref)?.contains(e)) found.pop()
    const box = e.getBoundingClientRect()
    if (box.width <= 0 || e.closest(SELECTOR)) continue
    found.push({ ref: refOf(e), role: 'text', name: text, ...(near(box) ? {} : { away: true }) })
  }
  return found
}

// The one part of the page a ref names, or an error when it is gone.
function part(args: SnapshotArgs): string {
  const e = args.epoch === epoch() ? nodeOf(args.within) : undefined
  if (!e?.isConnected) throw new Error('stale: the part of the page is gone')
  return outlineOf(e)
}

function pageOutline(): string {
  const frames = subframes()
  // Overlay frames first (they cover the page), then the page, then the frames in its flow.
  return [
    ...frames.filter((f) => f.overlay).map((f) => outline(f.doc, f)),
    outline(),
    ...frames.filter((f) => !f.overlay).map((f) => outline(f.doc, f)),
  ]
    .filter(Boolean)
    .join('\n')
}

/** The snapshot as the native side reads it. */
interface Snapshot {
  readonly epoch: string
  readonly url: string
  readonly title: string
  readonly outline: string
  readonly elements: readonly Control[]
  /** Where the page is scrolled to, in screens, and how many it holds. */
  readonly stand: Stand
}

export function snapshot(args: SnapshotArgs | null): Snapshot | null {
  if (!document.body) return null
  for (const [id, e] of nodes) if (!e.isConnected || !e.ownerDocument.defaultView) nodes.delete(id)
  for (const { frame } of subframes()) quiet(frame.contentWindow)
  const name = args?.named
  const whole = name !== undefined
  const elements = whole ? [...controls(true), ...saying(name)] : controls(false)
  // A list that draws its rows anew as one is scrolled to replaces the very control just named.
  mark(whole ? elements.filter((one) => one.name === name || one.of === undefined) : elements)
  const page = pageOf()
  return {
    epoch: epoch(),
    url: location.href.slice(0, 2000),
    title: document.title.slice(0, 200),
    outline: whole ? '' : args?.within === undefined ? pageOutline() : part(args),
    elements,
    stand: standOf(page, page.scrollTop),
  }
}

/**
 * Where a real pointer goes, for a host that has one (Chrome's debugger): the element a ref names
 * made ready (`target.ts`), its point in the top window's viewport, and a watch over the press
 * that follows. The page may move in the moment between: a press that would land on something else
 * is stopped before the page hears it, and what got in the way is said (`settle`).
 */
import { isControl } from './controls'
import { labelOf } from './names'
import { frameOf } from './frames'
import { begin } from './network'
import { deep, inside, isElement, type Loose, standing, topAt, viewOf } from './seen'
import { type ActArgs, both, pointOf, saidOf, type Target, usable } from './target'

/** A point in the top window's viewport, in CSS pixels. */
export interface Point {
  readonly x: number
  readonly y: number
}

/** Where to press, and for a drag where to let go. */
export interface Aimed extends Point {
  readonly to?: Point
}

const PRESSES = [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
  'auxclick',
  'dblclick',
  'contextmenu',
] as const

/** How long a press is watched for: one that has not come by then is not this act's. */
const WATCH_MS = 3000

/** What the press now watched came to: what it hit instead of its target, or null. */
let strayed: string | null = null
let unwatch: () => void = () => undefined

// The control `hit` is in goes by the same name as one the page drew anew in its place.
const equal = (hit: Loose, name: string): boolean => {
  for (let n: Loose | null = hit; n; n = n.parentElement)
    if (isControl(n)) return labelOf(n) === name
  return false
}

// The first of the press's own events says where it landed: on the target, its equal where the
// page drew it anew meanwhile, what stands for it, or what it is shown in (a label over its box).
// Anything else is kept from the page.
function watch(e: Loose): void {
  unwatch()
  strayed = null
  const name = labelOf(e)
  const view = viewOf(e)
  const until = performance.now() + WATCH_MS
  let onTarget: boolean | null = null
  const heard = (event: Event): void => {
    if (!event.isTrusted || performance.now() > until) return
    const hit = event.composedPath()[0]
    if (onTarget === null && isElement(hit)) {
      onTarget = e.isConnected
        ? inside(hit, e) || inside(hit, standing(e)) || inside(e, hit)
        : equal(hit, name)
      if (!onTarget) strayed = saidOf(hit)
    }
    if (onTarget === false) {
      event.stopImmediatePropagation()
      event.preventDefault()
    }
  }
  for (const type of PRESSES) view.addEventListener(type, heard, { capture: true })
  unwatch = () => {
    for (const type of PRESSES) view.removeEventListener(type, heard, { capture: true })
  }
}

/** What the press now over hit instead of its target, or null: the watch ends. */
export function landed(): string | null {
  unwatch()
  unwatch = () => undefined
  const was = strayed
  strayed = null
  return was
}

/** A point of a frame of another site, as its own probe gave it, and the frame's place here. */
export interface ThroughArgs extends Point {
  readonly place: number
}

/** The point in this window's viewport where a frame shows the point `x`,`y` of its own: brought
 *  into view, and refused when something of this page lies over it. */
export function through({ place, x, y }: ThroughArgs): Point {
  const inner = window[place]
  const frame = [...deep(document.documentElement)].find(
    (e): e is HTMLIFrameElement =>
      /^I?FRAME$/.test(e.tagName) && 'contentWindow' in e && e.contentWindow === inner,
  )
  if (!inner || !frame) throw new Error('stale: the frame is gone')
  const at = (): Point => {
    const r = frame.getBoundingClientRect()
    const scale = frame.offsetWidth > 0 ? r.width / frame.offsetWidth : 1
    return { x: r.left + (frame.clientLeft + x) * scale, y: r.top + (frame.clientTop + y) * scale }
  }
  const seen = (p: Point) => p.x > 0 && p.y > 0 && p.x < innerWidth && p.y < innerHeight
  if (!seen(at())) frame.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  const point = at()
  if (!seen(point)) throw new Error('its place in the frame is out of view: scroll there first')
  const top = topAt(document, point.x, point.y)
  if (top && top !== frame && !inside(top, frame))
    throw new Error(`covered: ${saidOf(top)} is on top`)
  return point
}

const outer = ({ e, x, y }: Target): Point => {
  const frame = frameOf(e)
  return frame ? { x: frame.x + x, y: frame.y + y } : { x, y }
}

/** The point to press for an act on `ref`, the press watched; a drag's (`value`: where to) with
 *  the point to let go at. A control the page turned off is still one the pointer may rest on. */
export async function aim(args: ActArgs): Promise<Aimed> {
  begin()
  if (args.op === 'drag') {
    const { from, to } = await both(args)
    return { ...outer(from), to: outer(to) }
  }
  const at = await usable(args, args.op === 'hover')
  // Where a point is named, whatever is there is meant.
  if (pointOf(args.ref) === null && args.op !== 'hover') watch(at.e)
  return outer(at)
}

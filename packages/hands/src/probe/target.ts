/**
 * The element a ref names, made ready to be acted on: found (or its equal, where the page rendered
 * it anew), seen, enabled, brought into view, still, and on top at the point it is pressed. Every
 * act starts here, whoever presses: the page's own events (`act.ts`) or a real pointer the host
 * sends to the point (`aim.ts`).
 */
import { nameOf } from './names'
import { frameOf } from './frames'
import { again, epoch, nodeOf } from './refind'
import {
  type Box,
  closestDeep,
  DIALOG,
  inside,
  type Loose,
  present,
  standing,
  topAt,
  viewOf,
} from './seen'
import { messageOf, textOf } from './start'

/** What the native side hands an action: what to do, the element it names by its ref (in the
 *  document of the snapshot's epoch) and the value it takes. */
export interface ActArgs {
  readonly op?: string
  readonly ref?: string
  readonly epoch?: string
  readonly value?: unknown
}

/** The element an action is done on, where in its window it is pressed, and what is hit there. */
export interface Target {
  readonly e: Loose
  readonly x: number
  readonly y: number
  readonly hit: Loose
}

/** A while to wait, `ms` milliseconds. */
export const pause = (ms: number): Promise<unknown> =>
  new Promise((resolve) => setTimeout(resolve, ms))

/** What a page draws as it is scrolled, drawn: two frames, or a moment where none come. */
export const drawn = (): Promise<unknown> =>
  Promise.race([
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    pause(60),
  ])

/** The point an act names where the outline has no name to give (a map, a canvas): `at 640,380`,
 *  in CSS pixels of the view, as a picture of the page shows it; null for a ref. */
export const pointOf = (ref: unknown): { readonly x: number; readonly y: number } | null => {
  const said = /^at (\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(textOf(ref ?? ''))
  return said ? { x: Number(said[1]), y: Number(said[2]) } : null
}

// What is at a point of the view: a press there takes whatever lies on top.
function onPoint({ x, y }: { readonly x: number; readonly y: number }): Target {
  if (x >= innerWidth || y >= innerHeight)
    throw new Error(`${x},${y} is outside the page's view, which is ${innerWidth}x${innerHeight}`)
  const top = topAt(document, x, y) ?? document.documentElement
  return { e: top, x, y, hit: top }
}

/** An element in a few words, for a refusal: its tag and what it is called. */
export const saidOf = (e: Element): string => `${e.tagName.toLowerCase()} "${nameOf(e)}"`

// What covers a target, named so the next step can deal with it: the dialog it belongs to (by
// its label or first heading), or the one beside it (a backdrop is the dialog's sibling, often
// in the same shadow tree), else the element itself.
const coveredBy = (top: Element): Error => {
  const root = top.getRootNode()
  const dialog =
    closestDeep(top, DIALOG) ||
    top.parentElement?.querySelector(DIALOG) ||
    (root instanceof ShadowRoot ? root.querySelector(DIALOG) : null)
  if (dialog) {
    const title =
      nameOf(dialog.querySelector('h1,h2,h3,[role="heading"]')) ||
      dialog.getAttribute('aria-label') ||
      ''
    return new Error(
      `covered: a dialog "${title.slice(0, 80)}" is on top; answer or close it first`,
    )
  }
  return new Error(`covered: ${saidOf(top)} is on top`)
}

// The element a ref names, still attached, in a window and visible: the node it was, else its
// equal found again where the page rendered it anew.
export function named(args: ActArgs): Loose {
  if (args.epoch !== epoch()) throw new Error('stale: the page changed since the snapshot')
  const was = nodeOf(args.ref)
  const e =
    was?.isConnected && was.ownerDocument?.defaultView && present(was) ? was : again(args.ref)
  if (!e || !e.ownerDocument?.defaultView || !e.isConnected || !present(e))
    throw new Error('stale: the element is gone')
  return e
}

const enabled = (e: Loose): void => {
  if (e.matches(':disabled') || e.closest('[aria-disabled="true"]'))
    throw new Error('disabled (the page turned the control off)')
}

// The pieces an element is drawn in, the largest first: a link broken over two lines has one on
// each, and the middle of its whole box may be on neither.
const pieces = (e: Element): Box[] =>
  [...e.getClientRects()]
    .filter((r) => r.width >= 1 && r.height >= 1)
    .toSorted((a, b) => b.width * b.height - a.width * a.height)

// Where in a piece it is pressed: its middle, else a quarter in from either end, for one whose
// middle something else lies on.
const PLACES = [
  [0.5, 0.5],
  [0.25, 0.5],
  [0.75, 0.5],
  [0.5, 0.2],
  [0.5, 0.8],
] as const

const clamp = (value: number, most: number): number => Math.max(1, Math.min(value, most - 1))

// What is on top at the point, when it is not the target: null when a press there reaches it. A
// frame's element is on top of its document, and the frame on top of the page.
function inTheWay(e: Loose, x: number, y: number): Element | null {
  const shell = standing(e)
  const top = topAt(e.ownerDocument, x, y)
  if (top && !inside(top, e) && !inside(top, shell) && !inside(e, top)) return top
  const frame = frameOf(e)
  if (!frame) return null
  const outer = topAt(document, frame.x + x, frame.y + y)
  return outer && outer !== frame.frame && !outer.contains(frame.frame) ? outer : null
}

// A point of `e` that a press reaches, or what lies on the first one tried.
function reached(e: Loose): Target | Element {
  const view = viewOf(e)
  let first: Element | null = null
  for (const piece of pieces(standing(e)).slice(0, 3)) {
    for (const [across, down] of PLACES) {
      const x = clamp(piece.left + piece.width * across, view.innerWidth)
      const y = clamp(piece.top + piece.height * down, view.innerHeight)
      const top = inTheWay(e, x, y)
      if (top === null) {
        const hit = topAt(e.ownerDocument, x, y)
        return { e, x, y, hit: hit && inside(hit, e) ? hit : e }
      }
      first ??= top
    }
  }
  if (first === null) throw new Error('it has no visible size')
  return first
}

// The element in view with a point a press reaches: in the middle first, then at the top and the
// bottom, for one a bar that stays on screen lies over.
function target(args: ActArgs, off: boolean): Target {
  const e = named(args)
  if (!off) enabled(e)
  let first: Element | null = null
  for (const block of ['center', 'start', 'end'] as const) {
    standing(e).scrollIntoView({ block, inline: 'center', behavior: 'instant' })
    const found = reached(e)
    if ('hit' in found) return found
    first ??= found
  }
  throw first === null ? new Error('it has no visible size') : coveredBy(first)
}

/** The longest a control is waited for: one an overlay covers (a backdrop fading out), one the
 *  page turned off (a form that checks a name with its server before it lets go of Submit). */
const COVERED_MS = 1200
const DISABLED_MS = 3000

const WAITED = /^(covered|disabled)/

/** Until the element stands still, two looks alike, at most half a second: what slides in is
 *  pressed where it comes to rest, and a list that draws its rows anew as it is scrolled has
 *  drawn them. */
async function still(args: ActArgs, off: boolean, first: Target): Promise<Target> {
  let was = first
  const until = performance.now() + 500
  while (performance.now() < until) {
    const before = was.e.getBoundingClientRect()
    await drawn()
    const now = was.e.isConnected ? was.e.getBoundingClientRect() : null
    if (now && Math.abs(now.x - before.x) < 1 && Math.abs(now.y - before.y) < 1) return was
    was = target(args, off)
  }
  return was
}

/** The element ready to be acted on: a target an overlay still covers, or a control not enabled
 *  yet, is often a moment from usable, so it is looked for again before the act is refused. With
 *  `off` a control the page turned off will do (the pointer may rest on it). */
export async function usable(args: ActArgs, off = false): Promise<Target> {
  const point = pointOf(args.ref)
  if (point) return onPoint(point)
  const from = performance.now()
  for (;;) {
    try {
      return await still(args, off, target(args, off))
    } catch (error) {
      const why = textOf(messageOf(error))
      const most = why.startsWith('disabled') ? DISABLED_MS : COVERED_MS
      if (!WAITED.test(why) || performance.now() - from >= most) throw error
    }
    await pause(50)
  }
}

const inView = ({ e, x, y }: Target): boolean => {
  const view = viewOf(e)
  return x > 0 && y > 0 && x < view.innerWidth && y < view.innerHeight
}

// Where `args` is now, the page left as it stands: null when it is out of view or covered.
function where(args: ActArgs): Target | null {
  const point = pointOf(args.ref)
  if (point) return onPoint(point)
  const found = reached(named(args))
  return 'hit' in found && inView(found) ? found : null
}

/** The two ends of a drag, both in view at once: what is dragged (`ref`) and where to (`value`, a
 *  ref or a point). The page is scrolled to the one, or to the other, until both are. */
export async function both(args: ActArgs): Promise<{ from: Target; to: Target }> {
  const over: ActArgs = { ...args, ref: textOf(args.value ?? '') }
  for (const first of [args, over]) {
    await usable(first)
    const from = where(args)
    const to = where(over)
    if (from && to) return { from, to }
  }
  throw new Error('the two are never in view together: scroll until both show, then drag')
}

/**
 * Scrolling as a person does it: the page, or the pane an element is in, by a screen of it, to an
 * end, or until an element stands in the middle. A page whose body stands still and scrolls a
 * pane of its own is scrolled by that pane.
 */
import { epoch, nodeOf } from './refind'
import { deep, type Loose, viewOf, visible } from './seen'
import { pause } from './target'

/** Where to: a screen on or back, an end, or `ref` itself into the middle. */
const TO = ['down', 'up', 'top', 'bottom', 'here'] as const
type To = (typeof TO)[number]

export interface ScrollArgs {
  readonly to: string
  /** An element in the pane to scroll, or with `here` the one to show. */
  readonly ref?: string
  readonly epoch?: string
}

/** Where a pane stands: how many screens of it lie above, and how many it holds. */
export interface Stand {
  readonly moved: boolean
  readonly at: number
  readonly of: number
}

/** The part of a pane one step moves by: a little of the last screen stays, to go on from. */
const STEP = 0.85

const room = (e: Element): number => e.scrollHeight - e.clientHeight

const scrolls = (e: Element): boolean =>
  room(e) > 4 &&
  e.clientHeight > 40 &&
  (e === e.ownerDocument.scrollingElement ||
    /auto|scroll|overlay/.test(viewOf(e).getComputedStyle(e).overflowY))

/** The nearest pane `e` scrolls in, itself when it scrolls; else the page. */
function paneOf(e: Element): Element {
  for (let n: Element | null = e; n; n = n.parentElement) if (scrolls(n)) return n
  return pageOf()
}

const area = (e: Element): number => {
  const r = e.getBoundingClientRect()
  const wide = Math.min(r.right, innerWidth) - Math.max(r.left, 0)
  const tall = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)
  return wide > 0 && tall > 0 ? wide * tall : 0
}

/** The panes that scroll: those on screen, the largest first; or, `anywhere` in the page, the ones
 *  that hold the most. */
export function panes(anywhere = false): Element[] {
  const found: Element[] = []
  if (!document.body) return found
  for (const e of deep(document.body)) {
    if (e.scrollHeight - e.clientHeight <= 4 || !scrolls(e) || !visible(e)) continue
    if (anywhere || area(e) > 0) found.push(e)
  }
  const size = anywhere ? room : area
  return found.toSorted((a, b) => size(b) - size(a))
}

/** What scrolls when the page is scrolled: the document, or where it stands still its largest pane. */
export function pageOf(): Element {
  const whole = document.scrollingElement ?? document.documentElement
  return room(whole) > 4 ? whole : (panes()[0] ?? whole)
}

const round = (value: number): number => Math.round(value * 10) / 10

/** Where `pane` stands now, against where it stood. */
export const standOf = (pane: Element, was: number): Stand => ({
  moved: Math.abs(pane.scrollTop - was) > 1,
  at: round(pane.scrollTop / Math.max(1, pane.clientHeight)),
  of: round(pane.scrollHeight / Math.max(1, pane.clientHeight)),
})

const TOPS: Readonly<Record<Exclude<To, 'here'>, (pane: Element) => number>> = {
  down: (pane) => pane.scrollTop + pane.clientHeight * STEP,
  up: (pane) => pane.scrollTop - pane.clientHeight * STEP,
  top: () => 0,
  bottom: (pane) => pane.scrollHeight,
}

/** `pane` scrolled to `top`, and the page given a moment to draw what came into it. */
async function stand(pane: Element, top: number): Promise<void> {
  pane.scrollTo({ top, behavior: 'instant' })
  await pause(60)
}

export async function scroll(args: ScrollArgs): Promise<Stand> {
  const to = TO.find((one) => one === args.to)
  if (to === undefined)
    throw new Error(`a scroll goes ${TO.slice(0, 4).join(', ')}, not ${args.to}`)
  let e: Loose | undefined
  if (args.ref !== undefined) {
    e = args.epoch === epoch() ? nodeOf(args.ref) : undefined
    if (!e?.isConnected) throw new Error('stale: the element is gone')
  }
  const pane = e ? paneOf(e) : pageOf()
  const was = pane.scrollTop
  if (to === 'here') {
    e?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    await pause(60)
  } else await stand(pane, TOPS[to](pane))
  return standOf(pane, was)
}

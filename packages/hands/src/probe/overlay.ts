/**
 * The comment overlay: commenting's state, and what it draws over the page (the outline of what
 * is pointed at, the marks of comments sent, the card), in a closed shadow root the snapshot never
 * sees, inside the topmost modal dialog and in the top layer.
 *
 * The overlay is built and worked only through the builtins kept as the probe started (`dom`,
 * start.ts), never a method looked up on a prototype now, and its lists have no prototype: no
 * function a page put in place ever sees the root, the card or what sends it, so a page cannot
 * write a comment of its own and send it as the person's.
 */
import { type Rect } from './capture'
import { nth } from './nth'
import { bare, dom, textOf } from './start'

/** A box a card is anchored to: a rectangle with its bottom edge. */
export interface Anchor extends Rect {
  readonly bottom: number
}
/** The mark of a comment sent: its box, and what it is drawn over (an element, else a region). */
export interface Mark {
  readonly __proto__: null
  readonly box: HTMLElement
  readonly target: Element | null
  readonly rect: Anchor
}
/** Commenting's state, made with no prototype. */
interface Feedback {
  readonly __proto__: null
  on: boolean
  all: boolean
  sent: unknown
  host: HTMLElement | null
  root: ShadowRoot | null
  opened: boolean
  hover: HTMLElement | null
  card: HTMLElement | null
  note: HTMLTextAreaElement | null
  drag: HTMLElement | null
  start: { readonly x: number; readonly y: number } | null
  marks: Mark[]
  count: number
}
export const fb: Feedback = {
  __proto__: null,
  on: false,
  all: false,
  sent: 0,
  host: null,
  root: null,
  opened: false,
  hover: null,
  card: null,
  note: null,
  drag: null,
  start: null,
  marks: bare(),
  count: 0,
}
export const FB_HOST = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none'
const FB_CSS = `.o{position:fixed;box-sizing:border-box;border:2px solid #4f7cff;border-radius:3px;background:#4f7cff14;pointer-events:none;display:none}
.d{border-style:dashed}
.m{position:fixed;box-sizing:border-box;border-radius:3px;background:#ffb02033;outline:1px solid #ffb020aa;pointer-events:none}
.m b{position:absolute;top:-9px;left:-9px;min-width:18px;height:18px;border-radius:9px;background:#ffb020;color:#000;font:600 11px/18px system-ui;text-align:center}
.c{position:fixed;width:280px;padding:8px;border-radius:10px;background:#1d1d1f;color:#f2f2f2;font:13px system-ui;box-shadow:0 8px 28px #0006;pointer-events:auto}
.c textarea{box-sizing:border-box;width:100%;height:64px;resize:none;border:0;border-radius:6px;padding:6px;font:inherit;background:#2c2c2e;color:inherit;outline:none}
.c div{display:flex;justify-content:flex-end;gap:6px;margin-top:6px}
.c button{border:0;border-radius:6px;padding:4px 10px;font:inherit;background:#3a3a3c;color:inherit;cursor:pointer}
.c button.s{background:#4f7cff;color:#fff}
`

export const fbOurs = (node: EventTarget | null): boolean => {
  if (fb.root === null) return false
  if (node === fb.host) return true
  try {
    return !!dom.contains(fb.root, node)
  } catch {
    return false // not a node
  }
}
// An element of the overlay's own, of `kind`, its class `cls`, holding `text`.
export function fbMade<K extends keyof HTMLElementTagNameMap>(
  kind: K,
  cls?: string,
  text?: unknown,
): HTMLElementTagNameMap[K]
export function fbMade(kind: string, cls?: string, text?: unknown): HTMLElement {
  const e = dom.make(document, kind)
  if (cls) dom.attr(e, 'class', cls)
  if (text !== undefined) dom.text(e, textOf(text))
  return e
}
// `child` put last in `parent`, as `appendChild` puts it, and handed back.
export const put = <T extends Node>(parent: Node, child: T): T => {
  dom.append(parent, child)
  return child
}
// Focus options with no prototype, made afresh for each call.
export const unscrolled = (): FocusOptions & { readonly __proto__: null } => ({
  __proto__: null,
  preventScroll: true,
})

export function fbMount(): void {
  if (fb.root) return
  const host = dom.make(document, 'desk-feedback')
  dom.attr(host, 'aria-hidden', 'true')
  dom.attr(host, 'style', FB_HOST)
  // A manual popover: in the top layer once shown, above the page's dialogs and popovers, and
  // closed by nothing the page does.
  if (dom.showPopover) dom.attr(host, 'popover', 'manual')
  // Closed, so the page never reaches it; open only for checks (`all`, the native side's alone).
  fb.opened = fb.all
  fb.host = host
  const init: ShadowRootInit & { readonly __proto__: null } = {
    __proto__: null,
    mode: fb.opened ? 'open' : 'closed',
  }
  fb.root = dom.shadow(host, init)
  dom.append(fb.root, fbMade('style', '', FB_CSS))
  fb.hover = put(fb.root, fbMade('div', 'o'))
  fb.drag = put(fb.root, fbMade('div', 'o d'))
}

// The overlay taken away whole, its marks with it.
export function fbUnmount(): void {
  if (fb.host) dom.remove(fb.host)
  fb.host = fb.root = fb.card = fb.note = fb.hover = fb.drag = null
  fb.marks = bare()
}

// The modal dialog on top, if one is open: what is outside it is inert. The last open one in
// the document stands for the top.
function fbModal(): Element | null {
  try {
    const open = dom.allIn(document, 'dialog:modal')
    return open[dom.count(open) - 1] || null
  } catch {
    return null // no :modal in this engine
  }
}

// The overlay where the person can reach it and above all the page shows: inside the modal
// dialog open (else the page's root), shown again on top of the top layer. While the person
// types in a card in its place, it stays as it is.
export function fbRaise(): void {
  const host = fb.host
  if (!fb.root || !host) return
  const parent = fbModal() || document.documentElement
  const moved = dom.parent(host) !== parent
  if (moved) {
    try {
      dom.append(parent, host)
    } catch {
      return // not an element it can go in
    }
  }
  if (!dom.showPopover || (fb.card && !moved)) return
  try {
    if (dom.matches(host, ':popover-open')) dom.hidePopover(host)
    dom.showPopover(host)
  } catch {
    // Not shown as a popover: it is still drawn, at the top of the page's own layers.
  }
  if (moved && fb.note) dom.focus(fb.note, unscrolled())
}

// A box of the overlay drawn over `r`, or hidden; none before the overlay is mounted.
export const fbShow = (box: HTMLElement | null, r: Rect): void => {
  if (box)
    dom.attr(
      box,
      'style',
      `display:block;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`,
    )
}
export const fbHide = (box: HTMLElement | null): void => {
  if (box) dom.attr(box, 'style', 'display:none')
}

// The marks of comments sent, measured again as the page moves.
export function fbMeasure(): void {
  for (let i = 0; i < fb.marks.length; i++) {
    const mark = nth(fb.marks, i)
    const r = mark.target ? dom.rect(mark.target) : mark.rect
    // Gone, or no longer drawn (its dialog closed): no mark in the corner for it.
    if (mark.target && (!dom.connected(mark.target) || (!r.width && !r.height))) fbHide(mark.box)
    else fbShow(mark.box, r)
  }
}

// The card closes, and the outline of what it was about with it.
export function fbClose(): void {
  if (fb.card) dom.remove(fb.card)
  fb.card = fb.note = null
  fbHide(fb.hover)
  fbHide(fb.drag)
}

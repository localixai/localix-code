/**
 * Actions on what a snapshot observed, done with the page's own events where no real pointer or
 * keyboard reaches it (the window's own pages, a tab Chrome lets no debugger into): the click in
 * its kinds, the pointer resting on an element or dragging one to another, the Enter, the fill and
 * the choice made on it.
 */
import { choose, type Done, OK } from './choose'
import { begin } from './network'
import { type Loose, viewOf } from './seen'
import { type ActArgs, both, type Target, usable } from './target'
import { textOf } from './start'
import { fill, insertText } from './typing'

/** A point of the element's own window. */
interface Point {
  readonly x: number
  readonly y: number
}

/** A press as its events say it: the button, which press of a double one, and the drag's data. */
interface Press {
  readonly button?: number
  readonly detail?: number
}

// Events and prototypes from the element's own window: a frame is another realm.
function mouse(el: Element, type: string, { x, y }: Point, press: Press = {}): boolean {
  const view = viewOf(el)
  const down = type.endsWith('down')
  const button = press.button ?? 0
  const init = {
    bubbles: !/(enter|leave)$/.test(type),
    cancelable: true,
    composed: true,
    view,
    clientX: x,
    clientY: y,
    button,
    buttons: down ? (button === 2 ? 2 : 1) : 0,
    detail: type.startsWith('pointer') ? 0 : (press.detail ?? 1),
  }
  return el.dispatchEvent(
    type.startsWith('pointer')
      ? new view.PointerEvent(type, {
          ...init,
          pointerId: 1,
          isPrimary: true,
          pointerType: 'mouse',
        })
      : new view.MouseEvent(type, init),
  )
}

// The pointer comes to rest on an element: over it, into it and what holds it, and moving there.
function rest(at: Target): void {
  const { hit } = at
  for (const type of ['pointerover', 'mouseover']) mouse(hit, type, at)
  const into: Element[] = []
  for (let n: Element | null = hit; n; n = n.parentElement) into.unshift(n)
  for (const e of into) for (const type of ['pointerenter', 'mouseenter']) mouse(e, type, at)
  for (const type of ['pointermove', 'mousemove']) mouse(hit, type, at)
}

function click(at: Target, press: Press = {}): void {
  const { e, hit } = at
  for (const type of ['pointerdown', 'mousedown']) mouse(hit, type, at, press)
  e.focus?.({ preventScroll: true })
  for (const type of ['pointerup', 'mouseup']) mouse(hit, type, at, press)
  if (press.button !== 2) mouse(hit, 'click', at, press)
}

function twice(at: Target): void {
  click(at)
  click(at, { detail: 2 })
  mouse(at.hit, 'dblclick', at, { detail: 2 })
}

function context(at: Target): void {
  click(at, { button: 2 })
  mouse(at.hit, 'contextmenu', at, { button: 2, detail: 0 })
}

// One element carried onto another: a page that drags by the browser's own drag hears its events,
// one that follows the pointer hears that.
function drag(from: Target, to: Target): void {
  const view = viewOf(from.e)
  const source = from.hit.closest<Loose>('[draggable="true"]')
  for (const type of ['pointerdown', 'mousedown']) mouse(from.hit, type, from)
  if (source) {
    const dataTransfer = new view.DataTransfer()
    const tell = (e: Element, type: string, x: number, y: number) =>
      e.dispatchEvent(
        new view.DragEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: x,
          clientY: y,
          dataTransfer,
        }),
      )
    if (tell(source, 'dragstart', from.x, from.y)) {
      for (const type of ['dragenter', 'dragover', 'drop']) tell(to.hit, type, to.x, to.y)
      tell(source, 'dragend', to.x, to.y)
    }
    return
  }
  for (let step = 1; step <= 8; step++) {
    const at = {
      x: from.x + ((to.x - from.x) * step) / 8,
      y: from.y + ((to.y - from.y) * step) / 8,
    }
    // The pointer's own events go on to the element that took the press, as a captured pointer's.
    for (const type of ['pointermove', 'mousemove']) mouse(from.hit, type, at)
  }
  for (const type of ['pointerup', 'mouseup']) mouse(from.hit, type, to)
}

// Synthetic keys run no default action, so Enter submits the form itself unless a handler took it.
function enter(e: Loose): void {
  const init = { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, composed: true }
  const key = (type: string) => {
    const event = new (viewOf(e).KeyboardEvent)(type, init)
    Object.defineProperty(event, 'keyCode', { get: () => 13 })
    Object.defineProperty(event, 'which', { get: () => 13 })
    return e.dispatchEvent(event)
  }
  const proceed = key('keydown') && key('keypress')
  key('keyup')
  if (proceed && e.form) e.form.requestSubmit()
}

async function pressEnter(args: ActArgs): Promise<Done> {
  let e: Loose | null = args.ref ? (await usable(args)).e : document.activeElement
  // Focus inside a same-origin frame (an editor, a banner's field) is the frame's own.
  while (!args.ref && e?.contentDocument?.activeElement) e = e.contentDocument.activeElement
  if (!e || e === e.ownerDocument.body) throw new Error('no focused field to press Enter in')
  enter(e)
  return OK
}

/** An act that presses: the element ready, the pointer come to it, then `press`. */
const pressing =
  (press: (at: Target) => void, off = false) =>
  async (args: ActArgs): Promise<Done> => {
    const at = await usable(args, off)
    rest(at)
    press(at)
    return OK
  }

// Each operation an action names, by its name.
const OPS: { readonly [op: string]: ((args: ActArgs) => Done | Promise<Done>) | null | undefined } =
  {
    __proto__: null,
    press_enter: pressEnter,
    click: pressing((at) => click(at)),
    hover: pressing(() => undefined, true),
    double: pressing(twice),
    context: pressing(context),
    drag: async (args) => {
      const { from, to } = await both(args)
      rest(from)
      drag(from, to)
      return OK
    },
    type: async (args) => {
      await fill((await usable(args)).e, textOf(args.value ?? ''))
      return OK
    },
    select: async (args) => choose((await usable(args)).e, textOf(args.value ?? '')),
    // Text put where the focus is, after what is there.
    insert: (args) => {
      insertText(textOf(args.value ?? ''))
      return OK
    },
  }

export async function act(args: ActArgs): Promise<Done> {
  begin()
  const op = args.op === undefined ? undefined : OPS[args.op]
  if (!op) throw new Error('unknown operation ' + args.op)
  return op(args)
}

/**
 * Actions on what a snapshot observed: the element a ref names found and checked usable, the
 * click, the Enter, the fill and the choice made on it, the wait for the page to settle after,
 * and the reads of the whole text and of where an element sits.
 */
import { leaving } from './changes'
import { nameOf, optionsOf } from './controls'
import { frameOf, subframes } from './frames'
import { awaited, begin } from './network'
import { again, epoch, nodeOf } from './refind'
import { closestDeep, DIALOG, inViewport, type Loose, topAt, UNSEEN, viewOf, visible } from './seen'
import { messageOf, textOf } from './start'
import { fill, pause } from './typing'

/** What the native side hands an action: what to do, the element it names by its ref (in the
 *  document of the snapshot's epoch) and the value it takes. */
export interface ActArgs {
  readonly op?: string
  readonly ref?: string
  readonly epoch?: string
  readonly value?: unknown
}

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
  return new Error(`covered: ${top.tagName.toLowerCase()} "${nameOf(top)}" is on top`)
}

/** The element an action is done on, where in its window it is pressed, and what is hit there. */
interface Target {
  readonly e: Loose
  readonly x: number
  readonly y: number
  readonly hit: Loose
}

// The element a ref names, still attached, in a window and visible: the node it was, else its
// equal found again where the page rendered it anew. Enabled, too.
function named(args: ActArgs): { readonly e: Loose; readonly view: Window } {
  if (args.epoch !== epoch()) throw new Error('stale: the page changed since the snapshot')
  const was = nodeOf(args.ref)
  const e =
    was?.isConnected && was.ownerDocument?.defaultView && visible(was) ? was : again(args.ref)
  const view = e?.ownerDocument?.defaultView
  if (!e || !view || !e.isConnected || !visible(e)) throw new Error('stale: the element is gone')
  if (e.matches(':disabled') || e.closest('[aria-disabled="true"]'))
    throw new Error('disabled (the page turned the control off)')
  return { e, view }
}

// Resolve a ref for input: the same document, still attached, visible, enabled and on top. In a
// frame, on top of its document and the frame on top of the page.
function target(args: ActArgs): Target {
  const { e, view } = named(args)
  e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  const r = e.getBoundingClientRect()
  const x = Math.max(1, Math.min(r.left + r.width / 2, view.innerWidth - 1))
  const y = Math.max(1, Math.min(r.top + r.height / 2, view.innerHeight - 1))
  const top = topAt(e.ownerDocument, x, y)
  const label = top?.tagName === 'LABEL' && top.control === e
  if (top && !label && top !== e && !e.contains(top) && !top.contains(e)) throw coveredBy(top)
  const frame = frameOf(e)
  if (frame) {
    const outer = topAt(document, frame.x + x, frame.y + y)
    if (outer && outer !== frame.frame && !outer.contains(frame.frame)) throw coveredBy(outer)
  }
  return { e, x, y, hit: top && e.contains(top) ? top : e }
}

// Events and prototypes from the element's own window: a frame is another realm.
function mouse(el: Element, type: string, x: number, y: number): void {
  const view = viewOf(el)
  const down = type.endsWith('down')
  const init = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: down ? 1 : 0,
    detail: type.startsWith('pointer') ? 0 : 1,
  }
  el.dispatchEvent(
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

function click({ e, x, y, hit }: Target): void {
  for (const type of ['pointerover', 'mouseover', 'pointerdown', 'mousedown'])
    mouse(hit, type, x, y)
  e.focus?.({ preventScroll: true })
  for (const type of ['pointerup', 'mouseup', 'click']) mouse(hit, type, x, y)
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

// A target an overlay still covers, or a control not enabled yet, is often a moment from usable
// (a backdrop fading out, a button the form enables as it validates): looked for again for a
// short while before the action is refused.
const READY_MS = 600
async function usable(args: ActArgs): Promise<Target> {
  const until = performance.now() + READY_MS
  for (;;) {
    try {
      return target(args)
    } catch (error) {
      if (!/^(covered|disabled)/.test(textOf(messageOf(error))) || performance.now() >= until)
        throw error
    }
    await pause(50)
  }
}

/** What an action answers: done, and for a choice already made, that nothing changed. */
interface Done {
  readonly ok: true
  readonly unchanged?: true
}

const scroll = (args: ActArgs): Done => {
  scrollBy({ top: (args.op === 'scroll_down' ? 0.8 : -0.8) * innerHeight, behavior: 'instant' })
  return { ok: true }
}

async function pressEnter(args: ActArgs): Promise<Done> {
  let e: Loose | null = args.ref ? (await usable(args)).e : document.activeElement
  // Focus inside a same-origin frame (an editor, a banner's field) is the frame's own.
  while (!args.ref && e?.contentDocument?.activeElement) e = e.contentDocument.activeElement
  if (!e || e === e.ownerDocument.body) throw new Error('no focused field to press Enter in')
  enter(e)
  return { ok: true }
}

// How the outline shows an option: its label, else its text.
const optionLabel = (o: HTMLOptionElement): string => (o.label || o.text).trim()

async function choose(args: ActArgs): Promise<Done> {
  const { e } = await usable(args)
  if (e.tagName !== 'SELECT')
    throw new Error('not a dropdown: select works on a native <select> only')
  // The option's value first; else its label, as the outline shows it (`Large` for `L`).
  const wanted = textOf(args.value ?? '')
  const choices = optionsOf(e).filter((o) => !o.disabled)
  const option =
    choices.find((o) => o.value === wanted) ||
    choices.find((o) => optionLabel(o).toLowerCase() === wanted.trim().toLowerCase())
  if (!option) {
    const names = choices
      .slice(0, 20)
      .map((o) => (optionLabel(o) === o.value ? o.value : `${o.value} (${optionLabel(o)})`))
    throw new Error(
      `no option "${wanted.slice(0, 80)}" in this dropdown; its options are: ${names.join(', ') || 'none'}`,
    )
  }
  // Picking the option already chosen fires nothing in a browser; pages rely on that.
  if (option.selected) return { ok: true, unchanged: true }
  e.focus?.({ preventScroll: true })
  e.value = option.value
  e.dispatchEvent(new Event('input', { bubbles: true }))
  e.dispatchEvent(new Event('change', { bubbles: true }))
  return { ok: true }
}

// Each operation an action names, by its name.
const OPS: { readonly [op: string]: ((args: ActArgs) => Done | Promise<Done>) | null | undefined } =
  {
    __proto__: null,
    scroll_down: scroll,
    scroll_up: scroll,
    press_enter: pressEnter,
    click: async (args) => {
      click(await usable(args))
      return { ok: true }
    },
    type: async (args) => {
      await fill((await usable(args)).e, textOf(args.value ?? ''))
      return { ok: true }
    },
    select: choose,
  }

export async function act(args: ActArgs): Promise<Done> {
  begin()
  const op = args.op === undefined ? undefined : OPS[args.op]
  if (!op) throw new Error('unknown operation ' + args.op)
  return op(args)
}

// After an action: until the DOM has been quiet for 100 ms (at least 30 ms), at most 700 ms;
// while a request the action started is out (a search's results, a save), until it is answered
// and the page has drawn the answer, at most 2 s; after typing into a combobox, until its
// options show (suggestions come from the network: up to 1.5 s, and only as long as none are
// shown). A page that unloads ends it. Polled on a timer: animation frames stop in a window the
// system considers in the background.
const SETTLE_QUIET = 100
const SETTLE_MAX = 700
const SETTLE_ASKED = 2000
const SETTLE_SUGGESTING = 1500

/** How an action's aftermath ended. */
interface Settled {
  readonly ok: true
  readonly navigating: boolean
  readonly watched: boolean
  readonly ms: number
}

export function settle(args: ActArgs): Promise<Settled> {
  const field = args.ref ? nodeOf(args.ref) : null
  const suggesting =
    args.op === 'type' &&
    /combobox|searchbox/.test(field?.getAttribute('role') || field?.type || '')
  return new Promise((resolve) => {
    const start = performance.now()
    let last = start
    let answered = start
    let done = false
    const observer = new MutationObserver(() => {
      last = performance.now()
    })
    for (const doc of [document, ...subframes().map((f) => f.doc)]) {
      observer.observe(doc, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      })
    }
    const finish = () => {
      if (done) return
      done = true
      observer.disconnect()
      removeEventListener('pagehide', finish)
      // With the Navigation API every navigation of this document is seen here (`leaving`): the
      // native side need not wait for one the page did not report (ad frames request many).
      resolve({
        ok: true,
        navigating: leaving,
        watched: !!window.navigation,
        ms: Math.round(performance.now() - start),
      })
    }
    addEventListener('pagehide', finish, { once: true })
    const poll = () => {
      if (done) return
      const now = performance.now()
      const out = awaited()
      if (out) answered = now
      const shown =
        !suggesting ||
        [...document.querySelectorAll('[role="option"]')].some(
          (o) => visible(o) && inViewport(o.getBoundingClientRect()),
        )
      const quiet =
        now - start >= 30 && now - last >= SETTLE_QUIET && now - answered >= SETTLE_QUIET
      const most = out
        ? SETTLE_ASKED
        : Math.max(
            suggesting ? SETTLE_SUGGESTING : SETTLE_MAX,
            Math.min(SETTLE_ASKED, answered - start + 3 * SETTLE_QUIET),
          )
      if ((quiet && shown && !out) || now - start >= most) finish()
      else setTimeout(poll, 15)
    }
    setTimeout(poll, 15)
  })
}

/** Which window of the text to read: where it starts and how long it is. */
export interface ReadArgs {
  readonly offset?: number
  readonly limit?: number
}

// The whole document's readable text, a window of it at a time.
export function read(args: ReadArgs | null | undefined): {
  text: string
  total: number
  offset: number
} {
  const text = (document.body?.innerText || '')
    .replace(UNSEEN, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
  const offset = Math.max(0, args?.offset || 0)
  let end = offset + (args?.limit || 6000)
  // A window never ends inside an emoji: the next one starts where this one ended.
  const high = text.charCodeAt(end - 1)
  if (end < text.length && end - 1 > offset && high >= 0xd800 && high <= 0xdbff) end--
  return { text: text.slice(offset, end), total: text.length, offset }
}

/** The element a screenshot is cropped to, by a CSS selector. */
export interface LocateArgs {
  readonly selector: string
}

// Where the element a screenshot is cropped to sits, in viewport pixels: scrolled into view
// first when it is not wholly there, with a little of what surrounds it, clipped to the viewport.
const CROP_MARGIN = 8
export function locate(args: LocateArgs): { x: number; y: number; width: number; height: number } {
  let e: Element | null
  try {
    e = document.querySelector(args.selector)
  } catch {
    throw new Error(`not a CSS selector: ${args.selector}`)
  }
  if (!e) throw new Error(`nothing on the page matches ${args.selector}`)
  const was = e.getBoundingClientRect()
  if (was.top < 0 || was.left < 0 || was.bottom > innerHeight || was.right > innerWidth) {
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  }
  const r = e.getBoundingClientRect()
  const left = Math.max(0, r.left - CROP_MARGIN),
    top = Math.max(0, r.top - CROP_MARGIN)
  const right = Math.min(innerWidth, r.right + CROP_MARGIN),
    bottom = Math.min(innerHeight, r.bottom + CROP_MARGIN)
  if (r.width < 1 || r.height < 1 || right - left < 1 || bottom - top < 1) {
    throw new Error(`${args.selector} has no visible size`)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

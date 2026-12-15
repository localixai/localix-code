/**
 * Visual feedback: while the person comments, a press on the page picks what is under it or
 * marks a region, and a card beside it takes a note that goes to the host as data.
 *
 * While the person comments, the page takes no presses. A click picks the element under the
 * pointer, a drag marks a region and the elements inside it, and a card anchored to it takes an
 * optional note. What was picked goes to the host as data ({fb}), where the agent reads it as
 * what the person did in the window. Everything is drawn by the overlay (overlay.ts), through the
 * builtins kept as the probe started.
 */
import { fbBox, fbClip, fbElement, fbSelector, type Rect } from './capture'
import { nth } from './nth'
import {
  type Anchor,
  fb,
  FB_HOST,
  fbClose,
  fbHide,
  fbMade,
  fbMeasure,
  fbMount,
  fbOurs,
  fbRaise,
  fbShow,
  fbUnmount,
  type Mark,
  put,
  unscrolled,
} from './overlay'
import { bare, dom, hasOwn, later, nextFrame, read, send } from './start'

const FB_MAX_MEMBERS = 8
const FB_DRAG = 6

// The leaves inside a region: elements wholly in it that hold no other element wholly in it.
function fbMembers(r: Rect) {
  const inside = (b: DOMRect) =>
    b.width > 0 &&
    b.left >= r.left &&
    b.top >= r.top &&
    b.right <= r.left + r.width &&
    b.bottom <= r.top + r.height
  const all = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (e) => !fbOurs(e) && inside(e.getBoundingClientRect()),
  )
  // Each element marks the nearest one of `all` above it: that one marks its own the same way.
  const members = new Set<Element>(all)
  const holders = new Set<Element>()
  for (const e of all) {
    for (let n = e.parentElement; n; n = n.parentElement) {
      if (members.has(n)) {
        holders.add(n)
        break
      }
    }
  }
  const leaves = all.filter((e) => !holders.has(e))
  return leaves
    .slice(0, FB_MAX_MEMBERS)
    .map((e) => ({ selector: fbSelector(e), text: fbClip(e.innerText || e.textContent, 80) }))
}

/** What a comment is about: an element, or a region and the elements in it. */
type Capture =
  | { readonly element: ReturnType<typeof fbElement> }
  | { readonly region: ReturnType<typeof fbBox>; readonly members: ReturnType<typeof fbMembers> }

// The card for one capture, beside what it is about: Enter sends, Escape drops it.
function fbOpen(capture: Capture, rect: Anchor, target: Element | null): void {
  const root = fb.root
  if (!root) return
  fbClose()
  const card = fbMade('div', 'c')
  const note = put(card, fbMade('textarea'))
  dom.attr(note, 'placeholder', 'What should change? (optional)')
  const row = put(card, fbMade('div'))
  const cancel = put(row, fbMade('button', '', 'Cancel'))
  const sendButton = put(row, fbMade('button', 's', 'Send'))
  const left = Math.min(Math.max(8, rect.left), innerWidth - 296)
  const below = rect.bottom + 120 < innerHeight
  dom.attr(
    card,
    'style',
    `left:${left}px;top:${below ? rect.bottom + 8 : Math.max(8, rect.top - 120)}px`,
  )
  // The card and outline go first, and the mark comes later: the host takes the picture of
  // what was commented on from the screen, which must show the page alone.
  const submit = () => {
    const said = dom.value(note).trim()
    fbClose()
    send({ fb: { ...capture, note: said, url: location.href, n: ++fb.count } })
    const n = fb.count
    later(() => {
      if (n > fb.count || !fb.root) return
      const box = fbMade('div', 'm')
      dom.append(box, fbMade('b', '', n))
      dom.append(fb.root, box)
      const mark: Mark = { __proto__: null, box, target, rect }
      fb.marks[fb.marks.length] = mark
      fbMeasure()
    }, 800)
  }
  dom.listen(sendButton, 'click', submit)
  dom.listen(cancel, 'click', fbClose)
  // A `keydown` listener is handed a KeyboardEvent.
  dom.listen(note, 'keydown', ((event: KeyboardEvent) => {
    dom.stop(event)
    const key = dom.key(event)
    if (key === 'Enter' && !dom.shift(event)) {
      dom.prevent(event)
      submit()
    } else if (key === 'Escape') {
      // The card's alone: a dialog under it stays open.
      dom.prevent(event)
      fbClose()
    }
  }) as EventListener)
  dom.append(root, card)
  fb.card = card
  fb.note = note
  dom.focus(note, unscrolled())
}

const fbAt = (x: number, y: number): Element | null => {
  const e = dom.pointed(document, x, y)
  return e && !fbOurs(e) && e !== document.documentElement ? e : null
}

// Whether `event` is on the overlay: its path, as the window sees it, holds the host.
const fbOnOurs = (event: Event): boolean => {
  const path = dom.path(event)
  for (let i = 0; i < path.length; i++) if (fbOurs(nth(path, i))) return true
  return false
}

// Presses on the page stop here while commenting: a control under the pointer is picked, not
// operated. The card's own events pass.
// Only the person's own presses (trusted): the page's scripts and the agent's actions go on
// as ever. `all` takes synthetic ones too, for checks.
function fbSwallow(event: Event): boolean {
  if (!fb.on || (!event.isTrusted && !fb.all) || fbOnOurs(event)) return false
  dom.prevent(event)
  dom.stopAll(event)
  return true
}

function fbDown(event: PointerEvent): void {
  if (!fbSwallow(event)) return
  fbRaise()
  fb.start = { x: event.clientX, y: event.clientY }
}

function fbMove(event: PointerEvent): void {
  if (!fb.on || !fb.root || fb.card || (!event.isTrusted && !fb.all)) return
  const s = fb.start
  if (s && Math.hypot(event.clientX - s.x, event.clientY - s.y) > FB_DRAG) {
    fbHide(fb.hover)
    const left = Math.min(s.x, event.clientX)
    const top = Math.min(s.y, event.clientY)
    return fbShow(fb.drag, {
      left,
      top,
      width: Math.abs(event.clientX - s.x),
      height: Math.abs(event.clientY - s.y),
    })
  }
  const e = fbAt(event.clientX, event.clientY)
  if (e) fbShow(fb.hover, dom.rect(e))
}

function fbUp(event: PointerEvent): void {
  if (!fbSwallow(event) || !fb.root) return
  const s = fb.start
  fb.start = null
  fbHide(fb.drag)
  fbHide(fb.hover)
  if (!s) return
  const width = Math.abs(event.clientX - s.x)
  const height = Math.abs(event.clientY - s.y)
  if (Math.hypot(width, height) > FB_DRAG) {
    const left = Math.min(s.x, event.clientX)
    const top = Math.min(s.y, event.clientY)
    const rect = { left, top, width, height, right: left + width, bottom: top + height }
    fbOpen({ region: fbBox(rect), members: fbMembers(rect) }, rect, null)
    return fbShow(fb.drag, rect)
  }
  const e = fbAt(event.clientX, event.clientY)
  if (!e) return
  fbOpen({ element: fbElement(e) }, dom.rect(e), e)
  fbShow(fb.hover, dom.rect(e))
}

// A dialog closed or a popover opened or closed: the overlay finds its place again. Its own
// toggles are its own.
const fbMoved = (event: Event): void => {
  if (!fb.root || event.target === fb.host || (!fb.on && !fb.marks.length)) return
  fbRaise()
  if (fb.marks.length) nextFrame(fbMeasure)
}

/** The window's presses, pointer, scrolls and dialogs watched for commenting. */
export function watchFeedback(): void {
  for (const type of [
    'click',
    'dblclick',
    'auxclick',
    'contextmenu',
    'touchstart',
    'touchend',
    'submit',
  ]) {
    addEventListener(type, fbSwallow, { capture: true })
  }
  addEventListener('pointerdown', fbDown, { capture: true })
  addEventListener('mousedown', fbSwallow, { capture: true })
  addEventListener('mouseup', fbSwallow, { capture: true })
  addEventListener('pointerup', fbUp, { capture: true })
  addEventListener('pointermove', fbMove, { capture: true, passive: true })
  addEventListener('scroll', () => fb.marks.length && nextFrame(fbMeasure), {
    capture: true,
    passive: true,
  })
  addEventListener('resize', () => fb.marks.length && nextFrame(fbMeasure))
  addEventListener('close', fbMoved, { capture: true })
  addEventListener('toggle', fbMoved, { capture: true })
}

// The native side turns commenting on or off; the marks of comments held stay until a batch is
// sent. Only what the call itself holds is read, never a member a page put on Object's
// prototype: `sent`, else the batch stays; `all`, else it stays as it was.
export function comment(args: unknown): boolean {
  const given = (name: string, otherwise: unknown) =>
    args !== null && typeof args === 'object' && hasOwn(args, name) ? read(args, name) : otherwise
  fb.on = Boolean(given('on', false))
  fb.all = Boolean(given('all', fb.all))
  const sent = given('sent', fb.sent)
  if (sent !== fb.sent) {
    fb.sent = sent
    for (let i = 0; i < fb.marks.length; i++) dom.remove(nth(fb.marks, i).box)
    fb.marks = bare()
    fb.count = 0
  }
  if (fb.on) {
    // A check reaches into an open root: one made for the other kind is made again.
    if (fb.root && fb.opened !== fb.all) fbUnmount()
    fbMount()
    fbRaise()
  } else if (fb.root) fbClose()
  if (fb.root && fb.host)
    dom.attr(fb.host, 'style', fb.on ? `${FB_HOST};cursor:crosshair` : FB_HOST)
  document.documentElement.style.cursor = fb.on ? 'crosshair' : ''
  return fb.on
}

//! What the page tells the person besides its content: its native dialogs, the words it announces
//! after an action, and the fields it refused.
import { subframes } from './frames'
import { isElement, type Loose, visible } from './seen'

// What the page tells the person besides its content: a native dialog (alert, confirm, prompt),
// which a window nobody sits at never shows, and words it announces in a live region after an
// action (a toast, "Saved", "Added to cart"), which may be gone by the next look. Each reply of
// the probe carries what was told since the last one (`told`, drained in evaluate.ts), so the
// native side keeps it whichever document the tab goes on to. A confirm or a prompt is answered
// Cancel unless the caller armed an answer (`answer`): nothing is agreed to on a page's say-so.
const MAX_TOLD = 8

/** One thing the page told: its kind, its words, and for a confirm or a prompt the answer given. */
export interface Notice {
  readonly kind: 'alert' | 'confirm' | 'prompt' | 'said' | 'field'
  readonly text: string
  readonly answer?: string
}

export const told: Notice[] = []
export const tell = (notice: Notice): void => {
  const last = told[told.length - 1]
  if (told.length < MAX_TOLD && !(last && last.kind === notice.kind && last.text === notice.text)) told.push(notice)
}
export const clip = (s: unknown, n = 300): string => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
let accept = false
let promptText: string | null = null

// The dialogs of `view` (this window, or a same-origin frame's) answered here.
export function quiet(view: Window | null): void {
  try {
    if (!view || view.__dloop_quiet) return
    Object.defineProperty(view, '__dloop_quiet', { value: true })
    view.alert = function (message: unknown) { tell({ kind: 'alert', text: clip(message) }) }
    view.confirm = function (message: unknown) {
      tell({ kind: 'confirm', text: clip(message), answer: accept ? 'OK' : 'Cancel' })
      return accept
    }
    view.prompt = function (message: unknown, value: unknown) {
      const given = accept ? String(promptText ?? value ?? '') : null
      tell({ kind: 'prompt', text: clip(message), answer: given === null ? 'Cancel' : `OK, "${clip(given, 80)}"` })
      return given
    }
  } catch {}
}

/** How `answer` arms this document: OK (with a prompt's text), or Cancel. */
export interface Answer {
  readonly accept?: unknown
  readonly text?: unknown
}

// `answer`: how this document answers a confirm or a prompt until told otherwise: OK (with
// `text` for a prompt), or Cancel.
export function answer(args: Answer | null | undefined): { accept: boolean } {
  accept = !!args?.accept
  promptText = typeof args?.text === 'string' ? args.text : null
  quietFrames()
  return { accept }
}

// The same-origin frames' dialogs, answered here too: a frame's own document has no probe.
export function quietFrames(): void {
  try {
    for (const { frame } of subframes()) quiet(frame.contentWindow)
  } catch {}
}

// A live region's words, told when they change while an action's aftermath lasts.
const LIVE = '[aria-live]:not([aria-live="off"]),[role="alert"],[role="status"],[role="log"],[role="alertdialog"],output'
const ANNOUNCE_MS = 5000
const CONTROLS = 'a[href],button,input,select,textarea,[role="button"],[role="link"],[role="checkbox"]'
let listening = -Infinity
// What each region last said, within one action's aftermath: the same toast shown again by a
// later action (a second "Order placed") is told again.
let announced = new WeakMap<Element, string>()
export const listen = (): void => {
  listening = performance.now() + ANNOUNCE_MS
  announced = new WeakMap()
}

// A field the page refused: marked invalid (`aria-invalid`), or one the browser found invalid
// when its form was sent (the `invalid` event: the browser's own bubble is never seen here),
// with the message that goes with it. Null for a field that is not refused.
const refused = new WeakSet<Element>()

/** This window's dialogs answered here, and its live regions and refused fields watched. */
export function watchTold(): void {
  quiet(window)
  new MutationObserver((records) => {
    if (performance.now() > listening) return
    const regions = new Set<Loose>()
    for (const record of records) {
      const at = isElement(record.target) ? record.target : record.target.parentElement
      const region = at?.closest?.<Loose>(LIVE)
      if (region) regions.add(region)
      for (const node of record.addedNodes) {
        const inner = isElement(node) && (node.matches(LIVE) ? node : node.querySelector<Loose>(LIVE))
        if (inner) regions.add(inner)
      }
    }
    for (const region of regions) {
      // A region with controls in it is content (a feed, a list marked live), not a message: its
      // changes are in the snapshot, and its words read as an announcement only mislead.
      if (region.querySelector(CONTROLS)) continue
      const text = clip(region.innerText || region.textContent, 200)
      if (!text || announced.get(region) === text || /^(loading|please wait|searching)\b/i.test(text)) continue
      announced.set(region, text)
      tell({ kind: 'said', text })
    }
  }).observe(document, { subtree: true, childList: true, characterData: true })
  addEventListener('invalid', (event) => { if (isElement(event.target)) refused.add(event.target) }, { capture: true })
}

const userInvalid = (e: Element): boolean => { try { return e.matches(':user-invalid') } catch { return false } }
const wordsOf = (e: Element, attribute: string): string => (e.getAttribute(attribute) || '').split(/\s+/).filter(Boolean)
  .map((id) => e.ownerDocument.getElementById(id)).filter((n): n is HTMLElement => !!n && visible(n))
  .map((n) => n.innerText).join(' ')
export function invalidOf(e: Loose): string | null {
  const native = e.validity && !e.validity.valid && (refused.has(e) || userInvalid(e))
  if (e.getAttribute('aria-invalid') !== 'true' && !native) return null
  const box = e.closest('label,fieldset,.form-group,.field') || e.parentElement
  const near = [...(box?.querySelectorAll<Loose>('[role="alert"],.invalid-feedback,.error,.error-message,.field-error') || [])]
    .filter((n) => n !== e && visible(n)).map((n) => n.innerText).join(' ')
  return clip(wordsOf(e, 'aria-errormessage') || near || wordsOf(e, 'aria-describedby') || e.validationMessage, 100)
}

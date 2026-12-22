/**
 * A wait in the page for text: until it shows `text` (in the page's text, or as a control's name or
 * value, as the outline gives them), at most `most` ms, looked for on a timer, since a page out of
 * sight draws no frames. The time is counted by the looks, so no clock of the page's is read.
 */
import { deep, shadowOf } from './seen'
import { dom, later } from './start'

/** What the native side hands a wait. */
export interface WaitArgs {
  readonly text?: unknown
  readonly most?: unknown
}

/** How often the page is looked at, in ms. */
const STEP_MS = 100

const NAMES = ['aria-label', 'title', 'placeholder', 'alt']

/** Whether any element `selector` matches has `holds` true, through the DOM's own methods the
 *  probe kept. */
function any(selector: string, holds: (e: Element) => boolean): boolean {
  const all = dom.allIn(document, selector)
  const count = dom.count(all)
  for (let at = 0; at < count; at++) {
    const e = all[at]
    if (e !== undefined && holds(e)) return true
  }
  return false
}

/** Whether a component's own tree, which the page's text leaves out, shows `wanted`. */
function component(wanted: string): boolean {
  if (!document.body) return false
  for (const e of deep(document.body)) {
    const tree = shadowOf(e)
    if (!tree) continue
    for (const child of tree.children)
      if (((child as HTMLElement).innerText ?? '').includes(wanted)) return true
  }
  return false
}

/** Whether the page shows `wanted` now. */
function shows(wanted: string): boolean {
  if ((document.body?.innerText ?? '').includes(wanted) || component(wanted)) return true
  const named = (e: Element) => NAMES.some((name) => (e.getAttribute(name) ?? '').includes(wanted))
  if (any('[aria-label],[title],[placeholder],[alt]', named)) return true
  return any('input,textarea,select', (e) => ((e as HTMLInputElement).value ?? '').includes(wanted))
}

/** Until the page shows `text`, at most `most` ms: whether it did, and after how long. */
export function wait(args: WaitArgs | null): Promise<{ shown: boolean; ms: number }> {
  const wanted = typeof args?.text === 'string' ? args.text : ''
  const most = typeof args?.most === 'number' && args.most > 0 ? args.most : 0
  if (wanted === '') return Promise.reject(new Error('a wait needs the text it waits for'))
  return new Promise((resolve) => {
    let waited = 0
    const look = () => {
      if (shows(wanted)) resolve({ shown: true, ms: waited })
      else if (waited >= most) resolve({ shown: false, ms: waited })
      else {
        waited += STEP_MS
        later(look, STEP_MS)
      }
    }
    look()
  })
}

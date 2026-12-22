/**
 * A page just opened, waited for until it has something to show: a document that loaded may still
 * be the empty shell its script draws the page into, a picture of a page to come, or a check that
 * sends the browser on in a moment.
 */
import { inViewport, type Loose, visible } from './seen'
import { pause } from './target'

/** How a wait for a page came out: whether it shows words or controls, and after how long. */
export interface Arrived {
  readonly shown: boolean
  readonly ms: number
}

/** The longest an empty page is waited for, and one that says it is still loading. */
const EMPTY_MS = 5000
const BUSY_MS = 2500

/** How long a page stands unchanged before it is taken as drawn. */
const QUIET_MS = 200

const CONTROLS = 'a[href],button,input:not([type="hidden"]),select,textarea,[role="button"]'

/** What pages show in the place of what is on its way. */
const BUSY =
  '[aria-busy="true"],[role="progressbar"]:not([aria-valuenow]),[class*="skeleton" i],[class*="spinner" i]'

const onScreen = (e: Loose): boolean => inViewport(e.getBoundingClientRect()) && visible(e)

const any = (selector: string): boolean => {
  let looked = 0
  for (const e of document.querySelectorAll<Loose>(selector)) {
    if (onScreen(e)) return true
    if (++looked > 60) return false
  }
  return false
}

const shows = (): boolean =>
  !!document.body && ((document.body.innerText ?? '').trim().length > 20 || any(CONTROLS))

export async function arrive(): Promise<Arrived> {
  const from = performance.now()
  let last = from
  const observer = new MutationObserver(() => (last = performance.now()))
  observer.observe(document, { subtree: true, childList: true, characterData: true })
  try {
    for (;;) {
      const now = performance.now()
      const ms = Math.round(now - from)
      const shown = shows()
      const most = shown ? (any(BUSY) ? BUSY_MS : 0) : EMPTY_MS
      const quiet = now - last >= QUIET_MS || ms >= BUSY_MS
      if (ms >= most && quiet && ms >= 60) return { shown, ms }
      await pause(40)
    }
  } finally {
    observer.disconnect()
  }
}

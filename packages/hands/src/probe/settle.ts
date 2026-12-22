/**
 * What follows an action: the page watched until it is quiet, a combobox's options shown; and
 * whether it is leaving for another document. What the page asked its server for is not seen from
 * here, a world apart from the page's scripts: the host hears it and has the page settle again.
 */
import { landed } from './aim'
import { leaving } from './changes'
import { subframes } from './frames'
import { nodeOf } from './refind'
import { inViewport, type Loose, visible } from './seen'
import type { ActArgs } from './target'

// After an action: until the DOM has been quiet for 100 ms, at most 700 ms; after typing into a
// combobox, until its options show (suggestions come from the network: up to 1.5 s, and only as
// long as none are shown). A page that unloads ends it. Polled on a timer: animation frames stop
// in a window the system considers in the background.
const SETTLE_QUIET = 100
const SETTLE_MAX = 700
const SETTLE_SUGGESTING = 1500
// A button the page turned off as it was pressed is a page at work (a form that sends itself a
// moment later, a payment): what it brings is waited for while the button stays off.
const SETTLE_WORKING = 3000

/** How an action's aftermath ended. */
interface Settled {
  readonly ok: true
  readonly navigating: boolean
  /** What the press hit instead of its target, when the page moved under it (`aim.ts`). */
  readonly strayed: string | null
  readonly ms: number
}

/** Whether a choice list's options are on screen. */
const suggested = (): boolean =>
  [...document.querySelectorAll('[role="option"]')].some(
    (o) => visible(o) && inViewport(o.getBoundingClientRect()),
  )

const off = (e: Loose): boolean =>
  e.isConnected &&
  (e.matches(':disabled') || e.matches('[aria-disabled="true"],[aria-busy="true"]'))

/** What is waited for after an act: a dropdown's suggestions, a button that was pressed. */
interface Awaited {
  readonly suggesting: boolean
  readonly pressed: Loose | null
}

function awaitedBy(args: ActArgs | null): Awaited {
  const field = args?.ref ? (nodeOf(args.ref) ?? null) : null
  const kind = field?.getAttribute('role') || field?.type || ''
  return {
    suggesting: args?.op === 'type' && /combobox|searchbox/.test(kind),
    // Pressed while it was on, so off now is what the press did.
    pressed: args?.op === 'click' ? field : null,
  }
}

/** How the page stands at one look: how long since it began, and since it changed. */
interface Look {
  readonly ms: number
  readonly still: number
}

// Whether the page has come to rest, or was waited for long enough.
function rested({ suggesting, pressed }: Awaited, { ms, still }: Look): boolean {
  const working = pressed !== null && !leaving && off(pressed)
  if (working) return ms >= SETTLE_WORKING
  if (ms >= (suggesting ? SETTLE_SUGGESTING : SETTLE_MAX)) return true
  return still >= SETTLE_QUIET && (!suggesting || suggested())
}

export function settle(args: ActArgs | null): Promise<Settled> {
  const wanted = awaitedBy(args)
  return new Promise((resolve) => {
    const start = performance.now()
    let last = start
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
      const ms = Math.round(performance.now() - start)
      resolve({ ok: true, navigating: leaving, strayed: landed(), ms })
    }
    addEventListener('pagehide', finish, { once: true })
    const poll = () => {
      if (done) return
      const now = performance.now()
      if (rested(wanted, { ms: now - start, still: now - last })) finish()
      else setTimeout(poll, 15)
    }
    setTimeout(poll, 15)
  })
}

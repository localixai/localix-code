/**
 * What follows an action: the page watched until it is quiet, the requests it sent answered and
 * their answer drawn, a combobox's options shown; and whether it is leaving for another document.
 */
import { landed } from './aim'
import { leaving } from './changes'
import { subframes } from './frames'
import { awaited } from './network'
import { nodeOf } from './refind'
import { inViewport, type Loose, visible } from './seen'
import type { ActArgs } from './target'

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

/** How the page stands at one look: how long since it began, changed, and had an answer. */
interface Look {
  readonly ms: number
  readonly still: number
  readonly answered: number
}

// Whether the page has come to rest, or was waited for long enough.
function rested({ suggesting, pressed }: Awaited, { ms, still, answered }: Look): boolean {
  const out = awaited()
  const working = pressed !== null && !leaving && off(pressed)
  if (working) return ms >= SETTLE_WORKING
  if (out) return ms >= SETTLE_ASKED
  const most = Math.max(
    suggesting ? SETTLE_SUGGESTING : SETTLE_MAX,
    Math.min(SETTLE_ASKED, ms - answered + 3 * SETTLE_QUIET),
  )
  if (ms >= most) return true
  const quiet = ms >= 30 && still >= SETTLE_QUIET && answered >= SETTLE_QUIET
  return quiet && (!suggesting || suggested())
}

export function settle(args: ActArgs | null): Promise<Settled> {
  const wanted = awaitedBy(args)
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
      const ms = Math.round(performance.now() - start)
      resolve({ ok: true, navigating: leaving, strayed: landed(), ms })
    }
    addEventListener('pagehide', finish, { once: true })
    const poll = () => {
      if (done) return
      const now = performance.now()
      if (awaited()) answered = now
      if (rested(wanted, { ms: now - start, still: now - last, answered: now - answered })) finish()
      else setTimeout(poll, 15)
    }
    setTimeout(poll, 15)
  })
}

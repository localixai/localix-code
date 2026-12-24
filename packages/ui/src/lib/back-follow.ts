/**
 * The system's Back gesture, followed while the finger is still on the screen (Android 13 and
 * later, told by the host as the gesture goes): the layer it would shut gives way a little with
 * every pixel, so the person sees what letting go will do. The top sheet sinks toward the bottom
 * and its veil thins; the open drawer slides toward its edge and shows the chat beside it; a page
 * over the chat slides to the right over what Back goes to (`page-back.ts`). Let go
 * past the system's point, the layer finishes leaving from where it stands (the host shuts it as
 * Back does); taken back, it returns to its place. Under Reduce Motion nothing follows: Back
 * only shuts. A menu and a dialog do not follow: Back shuts them as it always has. From an open chat
 * Back leads to the list, and the chat leans aside to show it (`drawer-lean.ts`). A page tab that
 * goes back in its own history stays where it is, and so does the window when the app is left: the
 * system shows that itself.
 *
 * Only `transform` and `opacity` are written, and nothing is read from the page between them but
 * the layer's size, once, as the gesture starts.
 */
import type { BackAct } from './back-steps.ts'
import { topLayer } from './back-steps.ts'
import { lean, leanTo, shutDrawer } from './drawer-lean.ts'
import { SETTLE_EASE } from './fling.ts'
import { pageParts, pageUnderNow } from './page-back.ts'
import { reducedMotion } from './screen.ts'

export const BACK_PHASES = ['start', 'progress', 'cancel', 'commit'] as const
type BackPhase = (typeof BACK_PHASES)[number]

/** One moment of the gesture: its phase and how far it has gone, 0 to 1. */
export interface BackStep {
  readonly phase: BackPhase
  readonly progress: number
}

/** The layers that follow the gesture. */
export type Follower = 'sheet' | 'drawer' | 'page'

/** How far a layer gives way at the gesture's end, as a share of its size. */
export const GIVE: { readonly [F in Follower]: number } = { sheet: 0.2, drawer: 0.25, page: 0.25 }

/** How long a layer takes to finish leaving, or to come back, once the finger lets go. */
const SETTLE_MS = 220

/** Each follower's way out: the sheet down, the drawer to the left. */
const TOWARD: { readonly [F in Follower]: (by: number) => string } = {
  sheet: (by) => `translate3d(0, ${by}px, 0)`,
  drawer: (by) => `translate3d(${-by}px, 0, 0)`,
  page: (by) => `translate3d(${by}px, 0, 0)`,
}

/** Where a follower stands `progress` of the way, on a layer `size` pixels tall or wide. */
export function givenWay(
  follower: Follower,
  progress: number,
  size: number,
): { readonly transform: string; readonly veil: number } {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  const by = Math.round(p * GIVE[follower] * size * 10) / 10
  return { transform: TOWARD[follower](by), veil: 1 - p / 2 }
}

interface Following {
  readonly follower: Follower
  readonly layer: HTMLElement
  readonly veil: HTMLElement | null
  readonly size: number
  /** Settings' frame whose list shows under a section giving way (`page-back.ts`). */
  readonly peek?: HTMLElement | null
}

/** The layer the next Back would shut, when it is one that follows. */
function followingNow(): Following | null {
  const top = topLayer()
  if (top !== undefined) {
    if (!top.matches('[data-vaul-drawer]')) return null
    const veil = document.querySelector<HTMLElement>('.lx-drawer-veil[data-touch]')
    return { follower: 'sheet', layer: top, veil, size: top.offsetHeight }
  }
  const drawer = document.querySelector<HTMLElement>('.lx-nav-drawer[data-open]')
  if (drawer) return { follower: 'drawer', layer: drawer, veil: null, size: drawer.offsetWidth }
  const page = pageParts(document, pageUnderNow())
  return page
    ? { follower: 'page', layer: page.moving, veil: null, size: innerWidth, peek: page.peek }
    : null
}

let now: Following | null = null
/** The drawer coming in under the chat, where Back leads to the list. */
let leaning: ReturnType<typeof shutDrawer> = null

function put(at: Following, transform: string, veil: number, ms: number): void {
  const motion = ms > 0 ? `${ms}ms ${SETTLE_EASE}` : null
  at.layer.style.transition = motion ? `transform ${motion}` : 'none'
  at.layer.style.transform = transform
  at.peek?.toggleAttribute('data-peek', true)
  if (at.veil) {
    at.veil.style.transition = motion ? `opacity ${motion}` : 'none'
    at.veil.style.opacity = String(veil)
  }
}

/** Gives the layer back its own styles, with no motion of its own from here. */
function release(at: Following): void {
  at.peek?.removeAttribute('data-peek')
  for (const element of [at.layer, at.veil]) {
    if (!element) continue
    element.setAttribute('data-still', '')
    element.style.removeProperty('transform')
    element.style.removeProperty('opacity')
    void element.getBoundingClientRect()
    element.style.removeProperty('transition')
    element.removeAttribute('data-still')
  }
}

/** The acts that take away what stands on the screen, which then follows. */
const FOLLOWS: { readonly [K in BackAct['kind']]: boolean } = {
  inside: false,
  layer: true,
  list: false,
  history: true,
  leave: false,
}

/** What each phase does to the layer that follows. */
const PHASE: { readonly [P in BackPhase]: (step: BackStep, act: BackAct) => void } = {
  start: (_step, { kind }) => {
    if (now) release(now)
    const still = reducedMotion()
    now = still || !FOLLOWS[kind] ? null : followingNow()
    leaning = still || kind !== 'list' ? null : shutDrawer()
  },
  progress: ({ progress }) => {
    if (leaning) lean(leaning, GIVE.drawer * Math.min(1, Math.max(0, progress)))
    if (!now) return
    const at = givenWay(now.follower, progress, now.size)
    put(now, at.transform, at.veil, 0)
  },
  cancel: () => {
    const [at, chat] = [now, leaning]
    now = leaning = null
    if (chat) leanTo(chat, false, SETTLE_MS)
    if (!at) return
    put(at, 'translate3d(0, 0, 0)', 1, SETTLE_MS)
    setTimeout(() => release(at), SETTLE_MS)
  },
  commit: () => {
    const [at, chat] = [now, leaning]
    now = leaning = null
    if (chat) leanTo(chat, true, SETTLE_MS)
    if (at) FINISH[at.follower](at)
  },
}

/**
 * How each follower finishes leaving once Back is let go past the point. The drawer stays in the
 * page shut: it glides out from where it stands, then its own styles come back. The sheet's own
 * leaving starts from where it stands (its keyframes name only where it ends), and its styles
 * come back once that is over, should the page keep it for the next time.
 */
const FINISH: { readonly [F in Follower]: (at: Following) => void } = {
  drawer: (at) => {
    put(at, 'translate3d(-100%, 0, 0)', 0, SETTLE_MS)
    setTimeout(() => release(at), SETTLE_MS)
  },
  // The page slides on off the screen as Back takes it away; what stays is given its styles back.
  page: (at) => {
    put(at, 'translate3d(100%, 0, 0)', 1, SETTLE_MS)
    setTimeout(() => release(at), SETTLE_MS)
  },
  sheet: (at) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(fallback)
      at.layer.removeEventListener('animationend', finish)
      at.layer.removeEventListener('animationcancel', finish)
      at.layer.removeEventListener('transitionend', finish)
      release(at)
    }
    const fallback = setTimeout(finish, SETTLE_MS * 2)
    at.layer.addEventListener('animationend', finish, { once: true })
    at.layer.addEventListener('animationcancel', finish, { once: true })
    at.layer.addEventListener('transitionend', finish, { once: true })
  },
}

/** Follows one moment of the system's Back gesture, which would do `act`. */
export function followBack(step: BackStep, act: BackAct): void {
  if (typeof document === 'undefined') return
  PHASE[step.phase](step, act)
}

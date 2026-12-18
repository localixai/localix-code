/**
 * The system's Back gesture, followed while the finger is still on the screen (Android 13 and
 * later, told by the host as the gesture goes): the layer it would shut gives way a little with
 * every pixel, so the person sees what letting go will do. The top sheet sinks toward the bottom
 * and its veil thins; the open drawer slides toward its edge and shows the chat beside it. Let go
 * past the system's point, the layer finishes leaving from where it stands (the host shuts it as
 * Back does); taken back, it returns to its place. Under Reduce Motion nothing follows: Back
 * only shuts. A menu, a dialog and a page do not follow: Back shuts them as it always has.
 *
 * Only `transform` and `opacity` are written, and nothing is read from the page between them but
 * the layer's size, once, as the gesture starts.
 */
import { SETTLE_EASE } from './fling.ts'

/** What is open over the page and shuts on Back, newest last (`closeTop` in the host). */
export const BACK_LAYERS =
  '.lx-popover, .lx-dialog, [role="dialog"][aria-modal="true"]:not(.lx-nav-drawer)'

export const BACK_PHASES = ['start', 'progress', 'cancel', 'commit'] as const
type BackPhase = (typeof BACK_PHASES)[number]

/** One moment of the gesture: its phase and how far it has gone, 0 to 1. */
export interface BackStep {
  readonly phase: BackPhase
  readonly progress: number
}

/** The layers that follow the gesture. */
export type Follower = 'sheet' | 'drawer'

/** How far a layer gives way at the gesture's end, as a share of its size. */
export const GIVE: { readonly [F in Follower]: number } = { sheet: 0.2, drawer: 0.25 }

/** How long a layer takes to finish leaving, or to come back, once the finger lets go. */
const SETTLE_MS = 220

/** Each follower's way out: the sheet down, the drawer to the left. */
const TOWARD: { readonly [F in Follower]: (by: number) => string } = {
  sheet: (by) => `translate3d(0, ${by}px, 0)`,
  drawer: (by) => `translate3d(${-by}px, 0, 0)`,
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
}

/** The layer the next Back would shut, when it is one that follows. */
function followingNow(): Following | null {
  const top = [...document.querySelectorAll<HTMLElement>(BACK_LAYERS)].at(-1)
  if (top !== undefined) {
    if (!top.matches('[data-vaul-drawer]')) return null
    const veil = document.querySelector<HTMLElement>('.lx-drawer-veil[data-touch]')
    return { follower: 'sheet', layer: top, veil, size: top.offsetHeight }
  }
  const drawer = document.querySelector<HTMLElement>('.lx-nav-drawer[data-open]')
  return drawer ? { follower: 'drawer', layer: drawer, veil: null, size: drawer.offsetWidth } : null
}

const reduced = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

let now: Following | null = null

function put(at: Following, transform: string, veil: number, ms: number): void {
  const motion = ms > 0 ? `${ms}ms ${SETTLE_EASE}` : null
  at.layer.style.transition = motion ? `transform ${motion}` : 'none'
  at.layer.style.transform = transform
  if (at.veil) {
    at.veil.style.transition = motion ? `opacity ${motion}` : 'none'
    at.veil.style.opacity = String(veil)
  }
}

/** Gives the layer back its own styles, with no motion of its own from here. */
function release(at: Following): void {
  for (const element of [at.layer, at.veil]) {
    if (!element) continue
    element.style.transition = 'none'
    element.style.removeProperty('transform')
    element.style.removeProperty('opacity')
    void element.getBoundingClientRect()
    element.style.removeProperty('transition')
  }
}

/** What each phase does to the layer that follows. */
const PHASE: { readonly [P in BackPhase]: (step: BackStep) => void } = {
  start: () => {
    if (now) release(now)
    now = reduced() ? null : followingNow()
  },
  progress: ({ progress }) => {
    if (!now) return
    const at = givenWay(now.follower, progress, now.size)
    put(now, at.transform, at.veil, 0)
  },
  cancel: () => {
    const at = now
    now = null
    if (!at) return
    put(at, 'translate3d(0, 0, 0)', 1, SETTLE_MS)
    setTimeout(() => release(at), SETTLE_MS)
  },
  commit: () => {
    const at = now
    now = null
    if (!at) return
    FINISH[at.follower](at)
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

/** Follows one moment of the system's Back gesture. */
export function followBack(step: BackStep): void {
  if (typeof document === 'undefined') return
  PHASE[step.phase](step)
}

/**
 * Android's Back key and gesture. The system hands them to the app's window before the page, so
 * the browser's own Back never fires. The page takes them, in the one order the ui keeps
 * (`back-steps.ts`): a page tab goes back in its own history, what is open over the page shuts (a
 * menu, a sheet, a dialog: each on Escape), an open chat leads to the list, the page steps back in
 * its history (the drawer and a page over the chat are steps of it, `phone-back.ts`), and with
 * nothing left the app steps behind the others. It never closes: the phone's own server runs in
 * the app's process.
 *
 * The window tells the gesture as it goes (`BackFollow.kt` in the phone plugin, Android 13 and
 * later; one press of the key is its commit alone): what Back takes away follows the finger
 * (`followBack`), and the commit is the press. With nothing left the window is told ahead
 * (`windowBackLeaves`) and, from Android 16, gives Back to the system, which shows the home screen
 * from under the app as it does for every other. The strips at the screen's edges where the
 * gesture starts are told too, so the page's own swipes leave them to it (`setGestureEdges`). A
 * window without that bridge hands Back over Tauri's own event.
 */
import type { BackAct, BackStep } from '@localix-code/ui'
import {
  BACK_PHASES,
  backLeaves,
  backNow,
  followBack,
  setGestureEdges,
  watchBack,
} from '@localix-code/ui'
import { onBackButtonPress } from '@tauri-apps/api/app'

import {
  edgesOf,
  windowBackLeaves,
  windowEdges,
  windowTakeBack,
  windowToBack,
} from './window-bridge.ts'

interface BackDeps {
  /** What Back does now. */
  readonly act: (canGoBack: boolean) => BackAct
  readonly shut: () => void
  readonly historyBack: () => void
  readonly toBack: () => void
}

const DOES: {
  readonly [K in BackAct['kind']]: (act: Extract<BackAct, { kind: K }>, deps: BackDeps) => void
} = {
  inside: ({ run }) => run(),
  layer: (_act, deps) => deps.shut(),
  list: ({ run }) => run(),
  history: (_act, { historyBack }) => historyBack(),
  leave: (_act, { toBack }) => toBack(),
}

/** What one press of Back does. */
export function onBack(deps: BackDeps, canGoBack: boolean): void {
  const act = deps.act(canGoBack)
  ;(DOES[act.kind] as (act: BackAct, deps: BackDeps) => void)(act, deps)
}

/**
 * Whether the page's history holds a step back. The page's own account comes first: the web view's
 * says there is none until the person has touched the page, and the app then left from under an
 * open sheet. `told` is the web view's, for one too old to have the page's.
 */
export function holdsBack(told: boolean): boolean {
  const { navigation } = globalThis as { navigation?: { readonly canGoBack?: boolean } }
  return navigation?.canGoBack ?? told
}

/** Shuts the newest thing open over the page by the key every one of them shuts on. */
function shut(): void {
  const target = document.activeElement ?? document.body
  // Cancelable as the system's own key is: a layer that leaves Escape to one above it says so.
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
}

/** One moment of the gesture as the window tells it, with whether the page has history. */
export interface Told extends BackStep {
  readonly canGoBack: boolean
}

/** The window's account of a moment of the gesture; null for one that does not read. */
export function toldOf(detail: unknown): Told | null {
  if (typeof detail !== 'object' || detail === null) return null
  const { phase, progress, canGoBack } = detail as Record<string, unknown>
  const known = BACK_PHASES.find((one) => one === phase)
  if (known === undefined) return null
  return {
    phase: known,
    progress: typeof progress === 'number' ? progress : 0,
    canGoBack: canGoBack === true,
  }
}

/** Follows one moment of the gesture; its commit is a press of Back. */
export function onTold(told: Told, deps: BackDeps): void {
  followBack(told, deps.act(told.canGoBack))
  if (told.phase === BACK_PHASES[3]) onBack(deps, told.canGoBack)
}

/** How long a layer that shuts may stay in the page as it leaves. */
const LEFT_MS = 400

/** Keeps the window told whether Back would leave the app, as that changes. */
function tellLeaves(): void {
  let told: boolean | null = null
  let later: ReturnType<typeof setTimeout> | undefined
  const look = (): void => {
    const leaves = backLeaves(holdsBack(false))
    if (leaves === told) return
    told = leaves
    windowBackLeaves(leaves)
  }
  const changed = (): void => {
    look()
    clearTimeout(later)
    later = setTimeout(look, LEFT_MS)
  }
  watchBack(changed)
  const { navigation } = globalThis as { navigation?: EventTarget }
  navigation?.addEventListener('currententrychange', changed)
  changed()
}

/** Takes Back for the page, on Android; elsewhere the hook is never called. */
export function watchBackKey(): void {
  const deps: BackDeps = {
    act: (canGoBack) => backNow(holdsBack(canGoBack)),
    shut,
    historyBack: () => window.history.back(),
    toBack: windowToBack,
  }
  const edges = windowEdges()
  if (edges !== null) setGestureEdges(edges)
  addEventListener('localix-edges', (event) => {
    const told = edgesOf((event as CustomEvent<unknown>).detail)
    if (told !== null) setGestureEdges(told)
  })
  addEventListener('localix-back', (event) => {
    const told = toldOf((event as CustomEvent<unknown>).detail)
    if (told !== null) onTold(told, deps)
  })
  if (windowTakeBack()) return tellLeaves()
  void onBackButtonPress(({ canGoBack }) => onBack(deps, canGoBack)).catch(() => undefined)
}

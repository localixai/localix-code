/**
 * Android's Back key and gesture. The system hands them to the app's window before the page, so
 * the browser's own Back never fires. The page takes them: Back shuts what is open over the page
 * (a menu, a sheet, a dialog: each shuts on Escape), else steps back in the page's history (the
 * drawer and a page over the chat are steps of it, `phone-back.ts`), else puts the app behind the
 * others. It never closes the app: the phone's own server runs in the app's process.
 *
 * The window tells the gesture as it goes (`BackFollow.kt` in the phone plugin, Android 13 and
 * later; one press of the key is its commit alone): the sheet or the drawer Back would shut
 * follows the finger (`followBack`), and the commit is the press. The strips at the screen's
 * edges where the gesture starts are told too, so the page's own swipes leave them to it
 * (`setGestureEdges`). A window without that bridge hands Back over Tauri's own event.
 */
import type { BackStep } from '@localix-code/ui'
import { BACK_LAYERS, BACK_PHASES, followBack, setGestureEdges } from '@localix-code/ui'
import { onBackButtonPress } from '@tauri-apps/api/app'

import { edgesOf, windowEdges, windowTakeBack, windowToBack } from './window-bridge.ts'

interface BackDeps {
  /** Shuts the newest thing open over the page; false when none is open. */
  readonly closeTop: () => boolean
  readonly historyBack: () => void
  readonly toBack: () => void
}

/** What one press of Back does. */
export function onBack(deps: BackDeps, canGoBack: boolean): void {
  if (deps.closeTop()) return
  if (canGoBack) deps.historyBack()
  else deps.toBack()
}

/** Shuts the newest thing open over the page by the key every one of them shuts on. */
function closeTop(): boolean {
  const open = [...document.querySelectorAll(BACK_LAYERS)].at(-1)
  if (open === undefined) return false
  const target = document.activeElement ?? document.body
  // Cancelable as the system's own key is: a layer that leaves Escape to one above it says so.
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  return true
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
  followBack(told)
  if (told.phase === BACK_PHASES[3]) onBack(deps, told.canGoBack)
}

/** Takes Back for the page, on Android; elsewhere the hook is never called. */
export function watchBackKey(): void {
  const deps: BackDeps = {
    closeTop,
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
  if (windowTakeBack()) return
  void onBackButtonPress(({ canGoBack }) => onBack(deps, canGoBack)).catch(() => undefined)
}

/**
 * The phone's haptics, in measure, only for what the person did or a result they wait for, and
 * only while they keep them on (Settings). The whole vocabulary is here; nothing else calls the
 * plugin:
 *
 * - `choice`: a selection tick, for picking one of a few (a sheet opened at a tap, a page, a
 *   segment, a color mode).
 * - `toggle`: a light tap as a switch flips.
 * - `press`: a firm tap for the one primary action of a screen that starts something long (make
 *   a server, start one).
 * - `threshold`: a light tap the moment a drag passes the point where letting go would act (shut
 *   a sheet, keep the drawer open, raise a sheet), once each time it passes.
 * - `send`: a light tap as a message goes.
 * - `reply`: a soft tap as the agent's reply starts.
 * - `done`, `success`: the system's success, a turn or a long task ended well, a key saved.
 * - `stopped`, `ask`, `warning`: the system's warning, a turn that ended otherwise, an agent's
 *   question, a dialog that asks before something is lost.
 * - `error`: the system's error, something the person asked for that failed.
 *
 * On Android the window plays each touch as the system's own feedback (`LocalixWindow.feel`,
 * `Haptics.kt`): crisp and tuned to the phone's motor, where the plugin's waveforms hum. Elsewhere
 * (iOS) the plugin plays it with the system's generators. A page with no app around it plays
 * none. Each command the plugin takes must be allowed in the window's capability
 * (`src-tauri/capabilities/default.json`, `tests/haptics.test.ts`).
 */
import { consoleLog } from '@localix-code/runtime'
import { impactFeedback, notificationFeedback, selectionFeedback } from '@tauri-apps/plugin-haptics'

import type { Cue } from './cues.ts'
import { prefs } from './prefs.ts'

export type Touch =
  | 'choice'
  | 'toggle'
  | 'press'
  | 'threshold'
  | 'send'
  | 'success'
  | 'warning'
  | 'error'
  | Cue

/** The plugin's commands each touch plays, by name: the capability must allow every one. */
export const COMMANDS = ['selection_feedback', 'impact_feedback', 'notification_feedback'] as const

const PLAY: { readonly [T in Touch]: () => Promise<unknown> } = {
  choice: () => selectionFeedback(),
  toggle: () => impactFeedback('light'),
  press: () => impactFeedback('medium'),
  threshold: () => impactFeedback('light'),
  send: () => impactFeedback('light'),
  reply: () => impactFeedback('soft'),
  done: () => notificationFeedback('success'),
  success: () => notificationFeedback('success'),
  stopped: () => notificationFeedback('warning'),
  ask: () => notificationFeedback('warning'),
  warning: () => notificationFeedback('warning'),
  error: () => notificationFeedback('error'),
}

/** Every touch by name: the window's `Haptics.kt` plays each one (`tests/haptics.test.ts`). */
export const TOUCHES = Object.keys(PLAY) as readonly Touch[]

interface WindowBridge {
  readonly feel?: (touch: string) => void
}

let refusalSaid = false

/** Plays `touch`, when haptics are on and the app is there to play it. */
export function feel(touch: Touch): void {
  if (!prefs.get().haptics || !('__TAURI_INTERNALS__' in window)) return
  const bridge = (window as unknown as { LocalixWindow?: WindowBridge }).LocalixWindow
  if (bridge?.feel) {
    bridge.feel(touch)
    return
  }
  PLAY[touch]().catch((error: unknown) => {
    // A phone without a vibrator, or one the system silenced, refuses quietly; a refusal by the
    // app's own permissions is a fault in the build, said once so it is never silent again.
    if (refusalSaid) return
    refusalSaid = true
    consoleLog.warn(`haptics: ${String(error)}`)
  })
}

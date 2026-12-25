/**
 * The app's haptics: every touch of the hand's vocabulary (`@localix-code/ui`'s `feel.ts`) played
 * by the phone. Where the shell says the window plays touches (Android) it does, as the system's own feedback (`Haptics.kt`, the
 * phone plugin): crisp and tuned to the phone's motor, where a plugin's waveforms hum. Elsewhere
 * (iOS) the haptics plugin plays it with the system's generators. A refusal by the app's own
 * permissions is a fault in the build, said once.
 */
import type { HandTouch } from '@localix-code/ui'
import { impactFeedback, notificationFeedback, selectionFeedback } from '@tauri-apps/plugin-haptics'

import { windowFeel } from './window-bridge.ts'

/** The plugin's commands each touch plays: the capability must allow every one. */
export const COMMANDS = ['selection_feedback', 'impact_feedback', 'notification_feedback'] as const

const PLAY: { readonly [T in HandTouch]: () => Promise<unknown> } = {
  choice: () => selectionFeedback(),
  toggle: () => impactFeedback('light'),
  press: () => impactFeedback('medium'),
  landed: () => impactFeedback('light'),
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

/** Plays `touch` on the phone (through the window where it can), `warn` told once if it may not. */
export function playTouch(
  touch: HandTouch,
  throughWindow: boolean,
  warn: (text: string) => void,
): void {
  if (throughWindow && windowFeel(touch)) return
  PLAY[touch]().catch((error: unknown) => {
    // A phone without a vibrator, or one the system silenced, refuses quietly; a refusal by the
    // app's own permissions is said once, so it is never silent again.
    if (said) return
    said = true
    warn(`haptics: ${String(error)}`)
  })
}

let said = false

/**
 * The phone's haptics, in measure, and only while the person keeps them on (Settings): a light
 * tick for a choice (a sheet, a tab, a switch), a light tap as a message is sent, a soft one as
 * the reply starts, a tick for an agent's step no oftener than `STEP_GAP_MS`, and the system's
 * success or warning as a turn ends or the agent asks. A page with no app around it plays none.
 */
import { impactFeedback, notificationFeedback, selectionFeedback } from '@tauri-apps/plugin-haptics'

import type { Cue } from './cues.ts'
import { prefs } from './prefs.ts'

export type Touch = 'choice' | 'send' | Cue

/** The closest two steps' ticks may come: a busy agent's steps would be a buzz. */
const STEP_GAP_MS = 1500

const PLAY: { readonly [T in Touch]: () => Promise<unknown> } = {
  choice: () => selectionFeedback(),
  send: () => impactFeedback('light'),
  reply: () => impactFeedback('soft'),
  step: () => selectionFeedback(),
  done: () => notificationFeedback('success'),
  stopped: () => notificationFeedback('warning'),
  ask: () => notificationFeedback('warning'),
}

let lastStep = 0

/** Plays `touch`, when haptics are on and the app is there to play it. */
export function feel(touch: Touch): void {
  if (!prefs.get().haptics || !('__TAURI_INTERNALS__' in window)) return
  if (touch === 'step') {
    const now = Date.now()
    if (now - lastStep < STEP_GAP_MS) return
    lastStep = now
  }
  // A phone without a vibrator, or one the system silenced, refuses: nothing to tell.
  PLAY[touch]().catch(() => undefined)
}

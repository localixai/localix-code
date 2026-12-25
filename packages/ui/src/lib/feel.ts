/**
 * What the hand is given, in measure: only for what the person did or a result they wait for.
 * The whole vocabulary is here, played by what the host gives; the ui names no device of its own.
 *
 * - `choice`: a selection tick, for picking one of a few (a sheet opened at a tap, a page).
 * - `toggle`: a light tap as a switch flips.
 * - `press`: a firm tap for the one primary action of a screen that starts something long.
 * - `landed`: a light tick as one part of a long task a person watches is done (a start's Linux).
 * - `threshold`: a drag passing the point where letting go would act, once each time it passes.
 * - `send`: a message going; `reply`: the agent's reply starting (`cues.ts`).
 * - `done`, `success`: a turn or a long task ended well, a key saved.
 * - `stopped`, `ask`, `warning`: a turn that ended otherwise, an agent's question, a dialog that
 *   asks before something is lost.
 * - `error`: something the person asked for that failed.
 *
 * A page with no app around it plays the browser's short vibration where the phone has one, for
 * the drag's threshold and a page's choice alone; an app plays its own (`setTouchPlayer`).
 */
import { preferences } from './preferences.ts'

export const HAND_TOUCHES = [
  'choice',
  'toggle',
  'press',
  'landed',
  'threshold',
  'send',
  'reply',
  'done',
  'success',
  'stopped',
  'ask',
  'warning',
  'error',
] as const
export type HandTouch = (typeof HAND_TOUCHES)[number]

/** The browser's vibration for each touch, in milliseconds; none where a buzz would say too much. */
const BUZZ: Readonly<Record<HandTouch, number>> = {
  choice: 6,
  toggle: 0,
  press: 0,
  landed: 6,
  threshold: 10,
  send: 0,
  reply: 0,
  done: 0,
  success: 0,
  stopped: 0,
  ask: 0,
  warning: 0,
  error: 0,
}

function vibrate(touch: HandTouch): void {
  const ms = BUZZ[touch]
  if (ms > 0 && typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms)
}

let play: (touch: HandTouch) => void = vibrate

export function feelTouch(touch: HandTouch): void {
  // Turned off in Settings, nothing is felt.
  if (preferences().haptics) play(touch)
}

/** Has the host's own haptics play every touch from now on. */
export function setTouchPlayer(next: (touch: HandTouch) => void): void {
  play = next
}

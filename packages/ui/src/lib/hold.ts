/**
 * A long press on a touch screen, as a path of one finger: pure, so its timing and its turns are
 * tested without a screen (`use-hold.ts` reads the finger and acts on what this says).
 *
 * A finger held still for `HOLD_MS` holds the row: the hand feels it, the row lifts and its
 * actions open (its sheet) with the finger still down, as a phone's own long press does. A row
 * that drags may still go on: moved past the drift, its actions shut and it becomes a drag under
 * the finger (`drag/touch-drag.ts`); lifted where it was, nothing more happens but the lift's
 * click being swallowed. A row that does not drag is over at the hold. A finger that moves before
 * the hold is a scroll or a swipe, and the press is let go.
 */

export interface Spot {
  readonly x: number
  readonly y: number
}

/** How long a finger stays still before the row is held: a little past Android's own 400 ms. */
export const HOLD_MS = 500
/** How far a still finger may drift before the hold, and how far a held one moves to drag. */
export const HOLD_DRIFT = 10

/** Where a press is: waiting for the hold, held, dragging, or over. */
const PHASES = ['waiting', 'held', 'dragging', 'over'] as const
type Phase = (typeof PHASES)[number]

export interface Press {
  readonly phase: Phase
  /** Where the finger came down. */
  readonly start: Spot
}

/** What a step of the press asks to be done. */
export type HoldAct = 'none' | 'hold' | 'actions' | 'lift' | 'drag' | 'drop' | 'cancel'

export interface Stepped {
  readonly press: Press
  readonly act: HoldAct
}

const far = (a: Spot, b: Spot): boolean => Math.hypot(a.x - b.x, a.y - b.y) > HOLD_DRIFT
const to = (press: Press, phase: Phase, act: HoldAct): Stepped => ({
  press: { ...press, phase },
  act,
})
const stay = (press: Press): Stepped => ({ press, act: 'none' })

/** A finger come down at `at`. */
export const pressAt = (at: Spot): Press => ({ phase: 'waiting', start: at })

/**
 * The finger stayed still for `HOLD_MS`: the row is held and its actions open. A row that drags
 * waits for the lift or a move; one that does not is done.
 */
export function held(press: Press, drags: boolean): Stepped {
  if (press.phase !== PHASES[0]) return stay(press)
  return drags ? to(press, 'held', 'hold') : to(press, 'over', 'actions')
}

/** What a move to `at` does in each phase. */
const ON_MOVE: { readonly [P in Phase]: (press: Press, at: Spot) => Stepped } = {
  waiting: (press, at) => (far(press.start, at) ? to(press, 'over', 'cancel') : stay(press)),
  held: (press, at) => (far(press.start, at) ? to(press, 'dragging', 'drag') : stay(press)),
  dragging: stay,
  over: stay,
}

/** What the lift does in each phase. */
const ON_LIFT: { readonly [P in Phase]: HoldAct } = {
  waiting: 'cancel',
  held: 'lift',
  dragging: 'drop',
  over: 'none',
}

/** The finger moved to `at`. */
export const moved = (press: Press, at: Spot): Stepped => ON_MOVE[press.phase](press, at)

/** The finger lifted. */
export const lifted = (press: Press): Stepped => to(press, 'over', ON_LIFT[press.phase])

/** The system took the touch (a scroll began, a gesture of its own). */
export const cancelled = (press: Press): Stepped =>
  to(press, 'over', ON_LIFT[press.phase] === 'none' ? 'none' : 'cancel')

/** Whether the page keeps the finger from scrolling now: from the hold until the press is over. */
export const keepsFinger = (press: Press): boolean => KEEPS[press.phase]

const KEEPS: { readonly [P in Phase]: boolean } = {
  waiting: false,
  held: true,
  dragging: true,
  over: false,
}

/**
 * The page's way in to its Localix Account, on every host (`account-steps.tsx` of the app, the
 * account preview): the host's `GateView` drawn by the product's gate
 * (`@localix-code/ui`'s `AccountGate`), each place it stands mapped to a step, and what a person
 * does there handed to the host's gate. A place that only waits draws no step.
 */
import type { GateStage } from '@localix-code/ui'
import { AccountGate as GateScreen } from '@localix-code/ui'

import type { AccountGate, GateView } from '../host/account-gate.ts'

type Of<A extends GateView['at']> = Extract<GateView, { at: A }>

/** Each place the host's gate stands, as the step the screen draws; open draws none. */
const STAGES: {
  readonly [A in GateView['at']]: (
    view: Of<A>,
    gate: AccountGate,
    later: (() => void) | undefined,
  ) => GateStage | null
} = {
  sign_in: (view, gate, later) => ({
    kind: 'sign-in',
    signIn: { ways: view.ways, start: (way) => void gate.start(way), later },
    refused: view.refused,
  }),
  // Waiting for the person's own browser, the page still here: it goes on by itself, or shows
  // the ways in again when the page is back with no answer. Any other wait is the window's
  // skeleton or the ways in, the host's to draw (`first-frame.ts`), never a step here.
  working: (view) => (view.away ? { kind: 'waiting', away: true } : null),
  // Joining the account goes on over the window (`join-step.tsx`).
  checking: () => null,
  enrol: () => null,
  refused: () => null,
  stopped: (view, gate) => ({
    kind: 'stopped',
    why: view.why,
    resumes: view.resumes === true,
    retry: () => void gate.retry(),
    signOut: () => void gate.signOut(),
  }),
  open: () => null,
}

export function GateStep(props: {
  readonly view: GateView
  readonly gate: AccountGate
  /** Puts the sign-in off, where the host's window has machines of its own (TERM-162). */
  readonly later?: (() => void) | undefined
}) {
  const stageOf = STAGES[props.view.at] as (
    view: GateView,
    gate: AccountGate,
    later: (() => void) | undefined,
  ) => GateStage | null
  const stage = stageOf(props.view, props.gate, props.later)
  return stage === null ? null : <GateScreen stage={stage} />
}

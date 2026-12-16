/**
 * What a host that signs in first draws at each place of the account's pass (`docs/ui.md`,
 * Waiting: structure first): the window, its skeleton, the ways in, or the gate's own step (a
 * stop that says why, the person's browser finishing a sign-in). Never a sentence that only
 * waits. Who decides: the gate's view says where the pass stands; the host says whether this
 * device is most likely signed in (`expected`: it signed in before and did not sign out, or it is
 * back from leaving to sign in) and whether the window is made; the screen remembers whether it
 * drew the ways in this run, so a press on one is not swapped for a skeleton.
 */
import type { GateView } from '../host/account-gate.ts'

/** What the host's page draws now. */
export type FirstFrame = 'window' | 'skeleton' | 'ways' | 'gate'

export interface FrameFacts {
  /** The host's window is made. */
  readonly made: boolean
  /** This device is most likely signed in. */
  readonly expected: boolean
  /** The ways in were drawn in this run. */
  readonly waysShown: boolean
}

export function firstFrame(view: GateView, facts: FrameFacts): FirstFrame {
  if (view.at === 'sign_in') return 'ways'
  // Once made, the window stays until the person is signed out; a later stop is said over it.
  if (facts.made) return 'window'
  if (view.at === 'stopped') return 'gate'
  if (view.at !== 'working') return 'skeleton'
  if (view.away === true) return 'gate'
  return facts.expected && !facts.waysShown ? 'skeleton' : 'ways'
}

/** The places of the pass at which the person is signed in. */
const SIGNED_IN: { readonly [At in GateView['at']]: boolean } = {
  sign_in: false,
  working: false,
  stopped: false,
  checking: true,
  enrol: true,
  refused: true,
  open: true,
}

/**
 * Whether the person is signed in at `view`, whatever this device's own joining says: a host
 * whose window reaches its machine with no relay (the Mac) makes its window from here on. A
 * device still read, asking or refused is signed in all the same: nothing but the sign-in holds
 * the window.
 */
export const signedIn = (view: GateView): boolean => SIGNED_IN[view.at]

/**
 * The apps of the window's talks (`spot-holds.ts`): where each is now, and where a text of its answer goes.
 */
import type { SessionId } from '@localix-code/contracts'

import type { Hold, SpotHolds } from './spot-holds.ts'
import { isSameApp } from './spot-kept.ts'
import type { SpotState } from './spot-state.ts'

interface Window {
  readonly state: () => SpotState
}

export class SpotPlaces {
  constructor(
    private readonly holds: SpotHolds,
    private readonly window: Window,
  ) {}

  /** What the agent of that session may reach, where it is now last; none, the person has taken it back. */
  readonly under = (session: string): readonly Hold[] => this.holds.places(session as SessionId)

  /** The window the answer is of: a button's text goes back where it was asked for, wherever the talk is
   *  by now; one of the person's own words to where they are. */
  asked(): number | null {
    const { session, desk, look, asked } = this.window.state()
    const hold = session === null ? null : this.holds.of(session)
    if (hold === null || look === null || asked === 'own') return desk
    return isSameApp(hold.app, look.spot.app) ? desk : hold.desk
  }
}

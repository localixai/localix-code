/**
 * A click in the app under the open window: the person has gone on with their own work, and the window goes out of the
 * way. It stays where they are in the middle of a message, by the keys or aloud: they look up what they write of.
 */
import { shrinkCall } from '../../voice/call.ts'
import type { SpotComing } from './spot-coming.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTurns } from './spot-turns.ts'

interface Window {
  readonly state: () => SpotState
  readonly leave: () => void
  /** Words stand in its field that were not sent. */
  readonly isWritten: () => boolean
  readonly speaks: () => boolean
}

export class SpotTouches {
  constructor(
    private readonly turns: Pick<SpotTurns, 'isBusy'>,
    private readonly coming: Pick<SpotComing, 'isJustSeen'>,
    private readonly window: Window,
  ) {}

  /** They clicked there, under that opening of the window. */
  touched(opening: number): void {
    const { state, leave, isWritten, speaks } = this.window
    const { stage, session, opening: now } = state()
    // It came by itself while they were at something there.
    if (stage !== 'open' || opening !== now || this.coming.isJustSeen()) return
    const isBusy = session !== null && this.turns.isBusy(session)
    const isBegun = !isBusy && isWritten()
    // A call goes on as its card, unless a message is half written and no agent is at work.
    if (!isBegun) shrinkCall(true)
    if (!isBegun && !speaks()) leave()
  }
}

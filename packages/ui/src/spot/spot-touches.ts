/**
 * What the person does in the app under the open window, as the window takes it: what they have chosen
 * there is what is asked about, the place a text of the answer is to go is where they click for it,
 * and else they have gone on with their own work, and the window goes out of the way.
 */
import { shrinkCall } from '../voice/call.ts'
import type { SpotComing } from './spot-coming.ts'
import { putsIn, stillAsked, touch } from './spot-kept.ts'
import type { Look, SpotPort } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTurns } from './spot-turns.ts'

interface Window {
  readonly state: () => SpotState
  readonly set: (next: Partial<SpotState>) => void
  readonly leave: () => void
  /** Words stand in its field that were not sent. */
  readonly isWritten: () => boolean
  readonly speaks: () => boolean
  /** The field's chip is of that place now. */
  readonly sight: (look: Look) => void
}

export class SpotTouches {
  constructor(
    private readonly port: SpotPort,
    private readonly turns: SpotTurns,
    private readonly coming: SpotComing,
    private readonly window: Window,
  ) {}

  /** They clicked or typed there. Where an agent is at work the app is its own, so the window folds; but never
   *  while they speak: they point at what they speak of. */
  touched(desk: number): void {
    this.taken(desk).catch((error: unknown) =>
      this.port.warn(`the app was not looked at again: ${String(error)}`),
    )
  }

  /** A call goes on as its card, unless a message is half written and no agent is at work. Whether one is. */
  private cards(): boolean {
    const { session } = this.window.state()
    const is = session !== null && this.turns.isBusy(session)
    if (is || !this.window.isWritten()) shrinkCall(true)
    return is
  }

  private async taken(desk: number): Promise<void> {
    const { state, set, leave, isWritten, speaks, sight } = this.window
    const { stage, session, asked, look, turn } = state()
    if (stage !== 'open' || desk !== state().desk || look === null) return
    if (state().seeks) return this.coming.follows()
    // It came by itself while they were typing.
    if (this.coming.isJustSeen()) return
    if (this.cards()) return speaks() ? undefined : leave()
    const brings = this.turns.brings()
    const next = await this.port.again(desk, !putsIn(asked))
    if (next === null || turn !== state().turn) return
    const begun = speaks() || isWritten()
    const does = touch(next, { look, asked }, { begun, brings })
    if (does !== 'takes') return does === 'leaves' ? leave() : undefined
    const still = brings ? asked : stillAsked({ session, asked, look }, next)
    set({ look: next, asked: still, note: null })
    sight(next)
  }
}

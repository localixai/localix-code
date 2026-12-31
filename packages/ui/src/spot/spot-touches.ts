/**
 * What the app under the open window tells while that is open. What the person does there: what they have
 * chosen is what is asked about, the place a text of the answer is to go is where they click for it,
 * and else they have gone on with their own work, and the window goes out of the way.
 *
 * And where the person is, of an app that had not told of itself as the window opened: one that is just
 * starting or busy, and any built on a browser's engine till it was asked once. The window is there at
 * once by the app's name (`Look.late`), and the rest comes into it as the app tells, whatever chat the
 * person has gone to in it meanwhile. A question that was sent by then waits for that, so it is of what
 * they see, though the window is folded by the time. An app that never answers is said to be so in the
 * window's place, or, where they are at something in it already, under that.
 */
import { shrinkCall } from '../voice/call.ts'
import type { SpotComing } from './spot-coming.ts'
import { putsIn, stillAsked, touch } from './spot-kept.ts'
import type { Look, SpotPort } from './spot-port.ts'
import type { Asked, SpotState } from './spot-state.ts'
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
  /** An app that is still to tell of itself. */
  private tells: Promise<void> | null = null
  /** What such a one told, by the hold on it: a message that went before goes with that. */
  private readonly late = new Map<number, Look>()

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

  /** The window is open over a place; `askedIn`: what was asked last in its chat, where that is of what stands there. */
  opened(desk: number, look: Look, askedIn: (look: Look) => Asked | null): void {
    for (const id of this.late.keys()) if (id !== this.turns.sent?.desk) this.late.delete(id)
    this.tells = look.late === true ? this.comes(desk, askedIn) : null
  }

  /** The window as a message goes from it, or as the last one went where it is folded: with what the app has told of itself, or
   *  as it is where that never does. */
  async told(): Promise<SpotState> {
    const open = this.window.state()
    const went = open.look === null ? (this.turns.sent ?? open) : open
    await this.tells
    const look = went.desk === null ? undefined : this.late.get(went.desk)
    return went.look?.late === true && look !== undefined ? { ...went, look } : went
  }

  private async comes(desk: number, askedIn: (look: Look) => Asked | null): Promise<void> {
    const { state, set, sight } = this.window
    const { turn, asked } = state()
    const look = await this.port.again(desk, true).catch((error: unknown) => {
      this.port.warn(`the app did not tell of itself: ${String(error)}`)
      return null
    })
    if (look === null) return
    const now = state()
    const isHere = now.desk === desk && now.look?.late === true
    if (look.late === true) return isHere ? this.unanswered(now, turn) : undefined
    this.late.set(desk, look)
    if (!isHere) return
    // What was asked meanwhile stands, and so does a chat they went to.
    const stands = now.turn !== turn || now.asked !== asked || now.starting
    set({ look, ...(stands ? {} : { asked: askedIn(look) }) })
    sight(look)
  }

  /** The app never answered. The window says so in its place, and a chat that came along with it waits in the corner. It stays
   *  where they are at a message, sent or not, or have gone to a chat in it since the `turn` it opened with. */
  private unanswered({ desk, look, session, turn: now }: SpotState, turn: number): void {
    const { isWritten, speaks, set } = this.window
    const isBusy = session !== null && this.turns.isBusy(session)
    const isAt = isWritten() || speaks() || isBusy || this.turns.sent?.desk === desk || now !== turn
    if (desk === null || look === null) return
    if (isAt) return set({ note: `${look.spot.app.name} does not answer` })
    this.port.silent(desk)
  }
}

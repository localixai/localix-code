/**
 * The apps of the window's talks, as they change: an agent opens one, or what it does in one brings
 * another in front, and the talk goes on there with what it knows. What it was in before is still held
 * (`spot-holds.ts`), so it can go back to it as to a tab. A chat the person has before them in Localix
 * Code comes along with the app its agent opens: that comes in front, and the window over it.
 */
import type { SessionId } from '@localix-code/contracts'

import type { Hold, SpotHolds } from './spot-holds.ts'
import { isSameApp } from './spot-kept.ts'
import type { Look, SpotPort } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'

interface Window {
  readonly state: () => SpotState
  readonly set: (next: Partial<SpotState>) => void
  readonly isOpen: (session: string) => boolean
  /** The field's chip is of that place now. */
  readonly sight: (look: Look) => void
  /** The chat comes from Localix Code's window into this one, over the app of that hold. */
  readonly brings: (session: SessionId, hold: Hold) => void
}

export class SpotPlaces {
  /** The chats the person has before them in Localix Code, as their agents ask for an app. */
  private readonly before = new Set<string>()

  constructor(
    private readonly port: SpotPort,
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

  /** Whether the person `is` at that chat in Localix Code's window. */
  sees(session: string, is: boolean): void {
    if (is) this.before.add(session)
    else this.before.delete(session)
  }

  /** Its agent opens an app, and the talk goes on there. Where the person is not at the talk it comes behind
   *  what they are at. */
  readonly go = async (session: string, app: string): Promise<Hold> => {
    const isOpen = this.window.isOpen(session)
    const comes = !isOpen && this.before.delete(session)
    const { desk, look } = await this.port.go(app, !isOpen && !comes)
    const hold = { desk, app: look.spot.app }
    this.comes(session as SessionId, desk, look)
    if (comes) this.window.brings(session as SessionId, hold)
    // They have left meanwhile, and the shell has it for a window that is open there.
    if (isOpen && !this.window.isOpen(session)) this.port.leave(desk, true)
    return hold
  }

  /** What its agent did on that hold has brought another app in front. */
  readonly moved = async (session: string, desk: number): Promise<void> => {
    const { turn } = this.window.state()
    const look = await this.port.where(desk)
    // The window was opened anew meanwhile, or folded: the talk may be in another place by now, and what stands in
    // the window is of the place the person has opened it over.
    const isPast = turn !== this.window.state().turn
    if (isPast && this.holds.of(session as SessionId)?.desk !== desk) return
    if (isPast && this.window.isOpen(session))
      return this.holds.point(session as SessionId, { desk, app: look.spot.app })
    this.comes(session as SessionId, desk, look)
  }

  /** The talk is there now, and the window over it, if it is open. */
  private comes(session: SessionId, desk: number, look: Look): void {
    const { app } = look.spot
    const { state, set, isOpen, sight } = this.window
    this.holds.point(session, { desk, app })
    const { desk: last, works } = state()
    if (!isOpen(session)) {
      set({
        works: works.map((each) => (each.session === session ? { ...each, desk, app } : each)),
      })
      return
    }
    set({ desk, look })
    sight(look)
    if (last !== null && last !== desk && !this.holds.keeps(last)) this.port.release(last)
  }
}

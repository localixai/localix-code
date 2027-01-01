/**
 * How the window over other apps comes along with nobody asking: a call, or a message that is being spoken, goes with the person from app to app, and the window with it. It
 * takes no keys then, since they may be typing. Anything else that comes, an answer or a question, looks out at the edge of the screen (`spot-shelf.tsx`).
 */
import { holdCall } from '../voice/call.ts'
import { SpotLater } from './spot-asked.ts'
import type { SpotPort } from './spot-port.ts'
import type { Later } from './spot-session.ts'
import type { SpotState } from './spot-state.ts'

/** One that came by itself is seen at least so long, whatever the person types meanwhile. */
const SEEN_MS = 6000

/** A click in another app has it in front by then. */
const CLICKED_MS = 250

/** It is open over the next app by then, or will not be. */
const CROSSED_MS = 2500

interface Window {
  readonly state: () => SpotState
  readonly set: (next: Partial<SpotState>) => void
  readonly leave: () => void
  /** Words stand in its field that were not sent. */
  readonly isWritten: () => boolean
}

export class SpotComing {
  /** The questions the person has folded away. */
  readonly later = new SpotLater()
  /** When it was opened last. */
  private since = 0

  constructor(
    private readonly port: SpotPort,
    private readonly wait: Later,
    private readonly window: Window,
  ) {}

  /** It is open now; by whom. */
  opened(asked: boolean): SpotState['by'] {
    this.since = Date.now()
    return asked ? 'person' : 'itself'
  }

  /** It has come by itself just now, maybe under the hands of who types. */
  isJustSeen(): boolean {
    return this.window.state().by === 'itself' && Date.now() - this.since < SEEN_MS
  }

  /** The person does something in it: whatever had opened it, it is theirs. */
  readonly stay = (): void => {
    if (this.window.state().by !== 'person') this.window.set({ by: 'person' })
  }

  /** The person has just gone to another app: it opens there, once that is in front. */
  goesAlong(stillGoing: () => boolean = () => true): void {
    this.wait(() => {
      if (this.window.state().stage === 'gone' && stillGoing()) this.port.open(null, false)
    }, CLICKED_MS)
  }

  /** The same with a window they speak in: it stays in sight and open on the way, so that nothing said is lost. */
  crosses(): void {
    const { opening, turn } = this.window.state()
    const isOnWay = () => this.window.state().turn === turn
    this.port.leave(opening, 'stays')
    this.wait(() => {
      if (isOnWay()) this.port.open(null, false)
    }, CLICKED_MS)
    // It may not open there: nobody would see that they are still heard.
    this.wait(() => {
      if (!isOnWay()) return
      holdCall(true)
      this.window.leave()
    }, CROSSED_MS)
  }
}

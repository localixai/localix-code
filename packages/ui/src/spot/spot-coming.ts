/**
 * How the window over other apps comes and goes with nobody asking: an answer that comes while it is folded
 * unfolds it over the app in front, so the person goes on from there, and so does the pointer that rests on
 * the folded one. It takes no keys then, since they may be typing. One the pointer unfolded folds as
 * the pointer goes, unless something was done in it.
 */
import type { PageStore } from '../page/store.ts'
import { holdCall } from '../voice/call.ts'
import { askIn, othersAsking, SpotLater } from './spot-asked.ts'
import { Folded } from './spot-folded.ts'
import type { SpotPort, SpotRefusal } from './spot-port.ts'
import type { Later } from './spot-session.ts'
import type { SpotState, Work } from './spot-state.ts'

/** An answer that unfolds by itself is seen at least so long, whatever the person types meanwhile. */
const SEEN_MS = 6000

/** A click in another app has it in front by then. */
const CLICKED_MS = 250

/** Why it could not open is read by then. */
const REFUSED_MS = 6000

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
  private readonly folded: Folded
  /** What it is being opened by, where the person has not asked for it. */
  private coming: SpotState['by'] = 'answer'
  /** When it was opened last. */
  private since = 0

  constructor(
    private readonly store: PageStore,
    private readonly port: SpotPort,
    private readonly wait: Later,
    private readonly window: Window,
  ) {
    this.folded = new Folded(wait, {
      news: (news) => window.set({ news }),
      rests: () => this.rests(),
      goes: () => this.goes(),
    })
  }

  readonly pointed = (is: boolean): void => this.folded.pointed(is)

  leaves(): void {
    this.folded.leaves()
  }

  /** It is open now; by whom. */
  opened(asked: boolean): SpotState['by'] {
    this.since = Date.now()
    return asked ? 'person' : this.coming
  }

  /** It has come with an answer just now, maybe under the hands of who types. */
  isJustSeen(): boolean {
    return this.window.state().by === 'answer' && Date.now() - this.since < SEEN_MS
  }

  /** The person does something in it: whatever had opened it, it is theirs. */
  readonly stay = (): void => {
    if (this.window.state().by !== 'person') this.window.set({ by: 'person' })
  }

  /** The person has clicked where a text of its answer goes: it is there again, over that place. */
  follows(): void {
    this.window.leave()
    this.goesAlong()
  }

  /** The person has just gone to another app: it opens there, once that is in front. */
  goesAlong(stillGoing: () => boolean = () => true): void {
    this.wait(() => {
      if (this.window.state().stage === 'gone' && stillGoing()) this.opens('answer', null)
    }, CLICKED_MS)
  }

  /** The same with a window they speak in: it stays in sight and open on the way, so that nothing said is lost. */
  crosses(): void {
    const { desk, turn } = this.window.state()
    const isOnWay = () => this.window.state().turn === turn
    this.port.leave(desk, true)
    this.wait(() => {
      if (isOnWay()) this.opens('answer', null)
    }, CLICKED_MS)
    // Over some apps it does not open: nobody would see that they are still heard.
    this.wait(() => {
      if (!isOnWay()) return
      holdCall(true)
      this.window.leave()
    }, CROSSED_MS)
  }

  /** It says why it could not open, and folds by itself; what the person can allow stays until they do. */
  refused(why: SpotRefusal): void {
    if (why === 'reads') return
    const { turn } = this.window.state()
    this.wait(() => {
      const now = this.window.state()
      if (now.stage === 'refused' && now.turn === turn) this.window.leave()
    }, REFUSED_MS)
  }

  /** A talk of the folded window is over. */
  ended({ desk }: Work): void {
    // Its line stands where the window cannot open: over an app that is left alone.
    this.folded.ended()
    if (!this.window.state().away && !this.asks()) this.opens('answer', desk)
  }

  /** A chat comes here from Localix Code's window, with the app its agent has opened. */
  brings(desk: number): void {
    this.opens('answer', desk)
  }

  /** A question stands there, unfolded. */
  private asks(): boolean {
    const { view } = this.store.snapshot()
    const state = this.window.state()
    const chats = [
      ...state.works.map(({ session }) => session),
      ...othersAsking(view, state).map(({ id }) => id),
    ]
    const later = this.later.now()
    return chats.map((id) => askIn(view, id)).some((ask) => ask !== null && !later.includes(ask))
  }

  /** Under a question nothing unfolds: that is there to be answered. */
  private rests(): void {
    if (this.window.state().stage !== 'open' && !this.asks()) this.opens('pointer', null)
  }

  private goes(): void {
    const { stage, by, speaks } = this.window.state()
    if (stage === 'open' && by === 'pointer' && !speaks && !this.window.isWritten())
      this.window.leave()
  }

  private opens(by: SpotState['by'], desk: number | null): void {
    this.coming = by
    this.port.open(desk, false)
  }
}

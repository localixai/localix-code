/**
 * The window over other apps while it is open: where the person is, and what was asked in it. Its talk is a
 * chat of Localix Code's, the one that is open there (`spot-here.ts`), and goes on in whichever app the window is
 * opened over next, an agent at work going on meanwhile, at the edge of the screen (`spot-shelf.tsx`). Come back to Localix Code, the person has it there. What it draws is `spot-window.tsx`.
 */
import type { Intent, SessionId } from '@localix-code/contracts'

import { setPreference } from '../../lib/preferences.ts'
import { shrinkCall } from '../../voice/call.ts'
import type { PageStore } from '../../page/store.ts'
import { SpotCallWay } from './spot-call-way.ts'
import { SpotComing } from './spot-coming.ts'
import { isWritten, SpotFresh } from './spot-fresh.ts'
import { SpotHere } from './spot-here.ts'
import { mineOf, type Mine } from './spot-mine.ts'
import type { SpotHears, SpotNow, SpotOpened, SpotPort, SpotTold } from './spot-port.ts'
import { later, SpotSessions, type Later } from './spot-session.ts'
import { NOTHING, type SpotState } from './spot-state.ts'
import { SpotTouches } from './spot-touches.ts'
import { SpotUnread } from './spot-unread.ts'
import { SpotTurns } from './spot-turns.ts'
import { shrinks, SpotVoice } from './spot-voice.ts'

export class SpotTalk {
  private now = NOTHING
  /** The chat the pointer has a look at; null, the one they are at. */
  private peeked: Partial<SpotNow> | null = null
  /** A new one was pressed for before the window was there: it is theirs as that comes. */
  private isWanted = false
  /** The pointer is at the shelf, and what it asked for is for it. */
  private isLooking = false
  /** They write or speak in it, or have called it: it stays, wherever the pointer goes. */
  private isHeld = false
  /** It was the pointer that had it come out. */
  private isPointed = false
  private readonly here = new SpotHere()
  private readonly fresh: SpotFresh
  private readonly unread = new SpotUnread()
  readonly coming: SpotComing
  readonly voice: SpotVoice
  private readonly turns: SpotTurns
  private readonly touches: SpotTouches
  private readonly call: SpotCallWay
  private readonly listeners = new Set<() => void>()
  private readonly sessions: SpotSessions
  /** The intents that are the window's own to answer; any other is the page's. */
  private readonly mine: Mine
  private readonly stops: readonly (() => void)[]

  constructor(
    private readonly store: PageStore,
    private readonly port: SpotPort,
    wait: Later = later,
  ) {
    const window = {
      state: this.state,
      set: (next: Partial<SpotState>) => this.set(next),
      leave: () => this.folds(),
      isWritten: () => this.now.session !== null && isWritten(store.host, this.now.session),
    }
    this.fresh = new SpotFresh(store.host)
    this.coming = new SpotComing(port, wait, window)
    this.voice = new SpotVoice(wait, window.set)
    this.turns = new SpotTurns(store, wait, {
      ...window,
      used: () => {
        // The words of a new chat went with it; those that wait for one stay as another is asked.
        if (this.sessions.used()) this.fresh.sent()
        // Nothing is half written any more.
        this.isHeld = !this.isPointed
        this.set({ current: this.now.session })
        // Localix Code goes to it too, as the person does.
        this.here.goes({ session: this.now.session })
      },
      follow: () => this.follow(),
    })
    const { speaks } = this.voice
    this.touches = new SpotTouches(this.turns, this.coming, { ...window, speaks })
    this.sessions = new SpotSessions(store, () => {
      this.set({ session: this.sessions.current() })
      if (this.now.stage === 'open') this.call.came(this.now.session)
    })
    this.mine = mineOf({
      send: (parts) => this.turns.send(parts),
      anew: (of) => this.begins(of),
    })
    this.call = new SpotCallWay(this.here, this.sessions, this.coming, { ...window, wait })
    this.stops = [
      this.call.stop,
      port.hear((what) => (this.told[what.kind] as (what: SpotTold) => void)(what)),
      store.subscribe(() => this.follow()),
    ]
  }

  readonly state = (): SpotState => this.now

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** Every intent of the drawn window goes through here. */
  readonly post = (intent: Intent): void => {
    const own = this.mine[intent.type] as ((intent: Intent) => void) | undefined
    return own === undefined ? this.store.host.post(intent) : own(intent)
  }

  /** The window folds into its corner and nothing is lost: an agent at work goes on. */
  readonly leave = (): void => (shrinks(this.now) ? undefined : this.folds())

  private folds(): void {
    this.voice.keep()
    // Before it is drawn folded, which the shell shows only once the window is left.
    this.port.leave(this.now.opening, 'folds')
    const { current } = this.now
    this.unread.passes()
    this.set({ ...this.bare(), current, turn: this.now.turn + 1 })
    this.sessions.leave()
  }

  /** Nothing is open; the shelf is where it was. */
  private bare(): SpotState {
    return { ...NOTHING, ...this.unread.now, place: this.now.place }
  }

  /** The next message begins a chat of its own, of the agent and the model there are. */
  readonly anew = (): void => this.begins(this.sessions.like(this.now.session))

  /** The person is in that project from now on, with a new chat. */
  readonly work = (folder: string): void => this.begins({ project: folder, folder })

  private begins(of: Partial<SpotNow>): void {
    this.isHeld = true
    if (this.now.now !== null) this.turnsTo({ ...this.now.now, ...of, session: null })
  }

  /** They go to another chat in the open window. */
  readonly pick = (session: string): void => {
    const { now, session: own } = this.now
    if (session === own) return this.stay()
    if (now === null) return this.goesTo(session)
    this.turnsTo({ ...now, ...this.sessions.placed(session) })
  }

  /** It is pressed at the shelf: they are at it from now on, in Localix Code's own window. */
  readonly goesTo = (session: string): void => {
    this.here.goes(this.sessions.placed(session))
    this.port.home(session, this.sessions.homeOf(session, this.now.now), true)
  }

  /** The pointer rests on that chat's mark, or, null, a file is brought to the one they are at: they have a look at it, and are still where they
   *  were. One that is open stays. */
  readonly peeks = (session: string | null): void => {
    if (session === null || session !== this.now.session)
      this.looksAt(session === null ? null : this.sessions.placed(session))
  }

  /** It rests on the way to a new one, which is of the agent and the model they have now. */
  readonly peeksNew = (): void => {
    const { session, current } = this.now
    if (session !== null && this.sessions.isNew(session)) return
    const like = this.sessions.like((current ?? session) as SessionId | null)
    this.looksAt({ ...like, session: null })
  }

  /** That is pressed: the new one is theirs, here, with the keys. */
  readonly goesNew = (): void => {
    this.isWanted = true
    this.peeksNew()
    this.wanted()
  }

  private wanted(): void {
    if (!this.isWanted || this.now.stage !== 'open') return
    this.isWanted = false
    this.stay()
  }

  private looksAt(peeked: Partial<SpotNow> | null): void {
    const { now, stage, by } = this.now
    this.isLooking = true
    if (stage === 'open' && (this.isHeld || by === 'itself')) return
    this.peeked = peeked
    if (now === null) return this.port.open('pointed')
    this.stands({ ...now, ...(peeked ?? this.here.at(now)) }, { ...this.stood(), by: 'pointer' })
  }

  /** The chat that goes on behind a call's bar is looked at. */
  readonly looks = (): void => {
    this.isHeld = false
    this.set({ by: 'pointer' })
  }

  /** The pointer has gone: what it had come out goes back into the shelf, whatever was pressed there, unless they write or speak in it. */
  readonly unpeeks = (): void => {
    this.isLooking = false
    this.isWanted = false
    const { stage, by } = this.now
    if (stage !== 'open' || by === 'itself' || this.isHeld) return
    // On a call it goes on behind the bar.
    if (shrinks(this.now)) this.set({ by: 'itself' })
    else this.folds()
  }

  /** The person writes in the window, or is about to: whatever had opened it, it is theirs, and stays. */
  readonly stay = (): void => {
    this.isHeld = true
    this.presses()
  }

  /** They press something in it: it is theirs, with the chat that is there and the keys, for as long as the pointer is at it. */
  readonly presses = (): void => {
    const { stage, by, session } = this.now
    if (stage !== 'open' || by === 'person') return
    if (by === 'pointer' && session !== null) {
      const isNew = this.sessions.isNew(session)
      this.here.goes(isNew ? { session: null } : this.sessions.placed(session))
      this.set({ current: this.lastOf(session) })
    }
    this.set({ by: 'person' })
  }

  /** The chat they were at last, which the shelf keeps: a new one is none to come back to until something is asked in it. */
  private lastOf(session: string | null): string | null {
    const isNone = session === null || this.sessions.isNew(session as SessionId)
    return isNone ? this.now.current : session
  }

  private stood(): Pick<SpotState, 'opening' | 'stage' | 'by'> {
    const { opening, stage, by } = this.now
    return { opening, stage, by }
  }

  /** They go back to the chat they wrote in before this one. */
  readonly before = (): void => {
    const last = this.sessions.before()
    if (last !== null) this.pick(last)
  }

  /** They are at another chat in the window; none, a new one. */
  private turnsTo(now: SpotNow): void {
    // What was said until now is a message that was begun here.
    this.voice.keep()
    this.here.goes(now)
    this.sessions.leave()
    this.stands(now, { ...this.stood(), by: 'person' })
  }

  /** The talk goes on in Localix Code's window, which comes in front with it. */
  readonly goesHome = (): void => this.home(true)

  /** The person comes to Localix Code: it shows the chat they were at here, and this window goes to its place there. */
  private home(front: boolean): void {
    const { stage, session, now, by } = this.now
    // One they only had a look at is not where they are.
    const open = stage === 'open' && by !== 'pointer' ? session : null
    const goes = this.here.home({ ...this.sessions.leaves(open), asked: front })
    this.call.home(goes)
    if (goes !== null) this.port.home(goes.session, this.sessions.homeOf(goes.session, now), front)
    this.unread.readsAll()
    this.set(this.unread.now)
    if (stage === 'open' && goes === null) this.folds()
  }

  /** The window is out of sight, its folded button too, until it is opened again. */
  readonly hide = (): void => {
    this.voice.hides()
    if (this.now.stage !== 'gone') this.folds()
    this.set({ away: true })
    this.port.leave(null, 'goes')
  }

  /** The chat they are at, to say its words by; null, a new one, or none. */
  readonly chatNow = (): string | null => this.sessions.talked()

  readonly stop = (): void => {
    for (const stop of this.stops) stop()
    this.fresh.stop()
    this.sessions.stop()
  }

  /** The machine told something. */
  private follow(): void {
    this.turns.heard()
    if (this.unread.hears(this.store.snapshot().view.sessions, this.now.session))
      this.set(this.unread.now)
  }

  /** The window opens over an app, and goes on with the talk that is the person's now; called to a question that looks out just then, with
   *  that one's. */
  private open({ opening, by: how, now: told }: SpotOpened): void {
    // The pointer was gone before it came.
    if (how === 'pointed' && !this.isLooking) return this.port.leave(opening, 'folds')
    this.isPointed = how === 'pointed'
    this.isHeld = !this.isPointed
    const there = this.here.now(told)
    const by = this.coming.opened(how)
    const asks = how === 'called' ? this.unread.asking(this.store.snapshot().view) : null
    const other = asks === null ? null : this.sessions.placed(asks)
    const placed = (by === 'pointer' ? this.peeked : other) ?? {}
    if (asks !== null) this.here.goes(placed)
    // Called on a call, it is for the session itself.
    if (by === 'person') shrinkCall(false)
    const now = { ...there, ...placed }
    const stays = this.call.stays(this.now, now.session)
    // One that still stood was over another app.
    if (stays === null) this.voice.keep()
    this.sessions.leave()
    const { held } = this.now
    this.stands(now, { stage: 'open', by, opening, held, ...stays })
    this.call.opened(this.now.session)
    this.wanted()
  }

  /** The window as it stands with that chat, or a new one. */
  private stands(now: SpotNow, next: Partial<SpotState>): void {
    this.sessions.open(now, now.session as SessionId | null)
    const session = this.sessions.current()
    const turn = this.now.turn + 1
    // It may have to be fetched first, and is before them all the same.
    this.unread.reads(now.session)
    this.unread.passes()
    const { current } = this.now
    this.set({
      ...this.bare(),
      current: next.by === 'pointer' ? current : this.lastOf(session ?? now.session),
      drawn: turn,
      ...next,
      turn,
      now,
      starting: session !== null && this.turns.isStarting(session),
      session,
    })
  }

  private readonly told: SpotHears = {
    opened: (opened) => this.open(opened),
    touched: ({ opening }) => this.touches.touched(opening),
    now: ({ now }) => {
      const there = this.here.now(now)
      this.sessions.now(there)
      this.set({ current: this.lastOf(there.session) })
      const { stage, session } = this.now
      // A chat that stands here stays, whatever is opened in Localix Code meanwhile.
      if (stage === 'open' && (session === null || this.sessions.isNew(session)))
        this.set({ now: { ...there, session: null } })
    },
    unopened: () => this.call.unopened(),
    place: ({ place }) => this.set({ place }),
    edge: ({ edge }) => setPreference('smallEdge', edge),
    held: ({ is }) => this.set({ held: is }),
    home: () => this.home(false),
    // The person is in another app now.
    closed: () => this.call.along(),
  }

  private set(next: Partial<SpotState>): void {
    this.now = { ...this.now, ...next }
    const { session } = this.now
    this.fresh.stands(session !== null && this.sessions.isNew(session) ? session : null)
    for (const listener of this.listeners) listener()
  }
}

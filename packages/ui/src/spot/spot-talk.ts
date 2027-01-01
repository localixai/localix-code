/**
 * The window over other apps while it is open: where the person is, what was asked last and what
 * the agent was told of it. A press of a button is a message of the window's session like any
 * other, its words the button's and its chip the app; the chip's text is written as the message
 * goes (`spot-view.ts`), from what the app shows just then; what the person chooses there meanwhile
 * is taken as they choose it. Its talk is a chat of Localix Code's, the one that is open there
 * (`spot-here.ts`), and goes on in whichever app the window is opened over next, an agent at work going on
 * meanwhile, in the stack (`Work`); an answer that comes then unfolds it. Come back to Localix Code, the
 * person has it there. What it draws is `spot-window.tsx`.
 */
import type { Intent, SessionId } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import type { DeedId } from './deeds.ts'
import { dropHandsAsk } from './hands-ask.ts'
import { handsCalled } from './spot-called.ts'
import { SpotCallWay } from './spot-call-way.ts'
import { SpotComing } from './spot-coming.ts'
import { isWritten, SpotFresh } from './spot-fresh.ts'
import { SpotControls } from './spot-controls.ts'
import { SpotHere } from './spot-here.ts'
import { SpotLeft } from './spot-left.ts'
import { SpotNative } from './spot-native.ts'
import { chipOf } from './spot-scope.ts'
import type { Look, SpotHears, SpotNow, SpotOpened, SpotPort, SpotTold } from './spot-port.ts'
import { mineOf, type Mine } from './spot-mine.ts'
import { SpotPlaces } from './spot-places.ts'
import { SpotPuts } from './spot-puts.ts'
import { SpotHolds, type Hold } from './spot-holds.ts'
import { later, SpotSessions, type Later } from './spot-session.ts'
import { NOTHING, overIn, without, workOf, type SpotState, type Work } from './spot-state.ts'
import { OWN, SpotTurns } from './spot-turns.ts'
import { SpotTouches } from './spot-touches.ts'
import { shrinks, SpotVoice } from './spot-voice.ts'
import { spotViews } from './spot-view.ts'

export class SpotTalk {
  private now = NOTHING
  /** The chat the person has taken back to Localix Code since the window was opened: they read it there. */
  private taken: string | null = null
  /** A button pressed before its session was there. */
  private pending: DeedId | null = null
  private readonly here = new SpotHere()
  private readonly left = new SpotLeft()
  private readonly holds: SpotHolds
  private readonly fresh: SpotFresh
  readonly coming: SpotComing
  readonly voice: SpotVoice
  readonly puts: SpotPuts
  readonly native: SpotNative
  readonly calls: ReturnType<typeof handsCalled>
  readonly controls: SpotControls
  private readonly turns: SpotTurns
  readonly places: SpotPlaces
  private readonly touches: SpotTouches
  private readonly call: SpotCallWay
  private readonly listeners = new Set<() => void>()
  private readonly sessions: SpotSessions
  private readonly views: ReturnType<typeof spotViews>
  /** The intents that are the window's own to answer; any other is the page's. */
  private readonly mine: Mine
  private readonly stops: readonly (() => void)[]

  /** `languages`: the person's, their own first. */
  constructor(
    private readonly store: PageStore,
    private readonly port: SpotPort,
    languages: () => readonly string[] = () => navigator.languages,
    wait: Later = later,
  ) {
    this.views = spotViews(port, languages, store, (session) => this.holds.places(session))
    const window = {
      state: this.state,
      set: (next: Partial<SpotState>) => this.set(next),
      leave: () => this.folds(),
      near: (text: string) => this.native.near(text),
      sight: (look: Look | null) => this.sight(look),
      isWritten: () => this.now.session !== null && isWritten(store.host, this.now.session),
    }
    this.fresh = new SpotFresh(store.host)
    this.coming = new SpotComing(store, port, wait, window)
    this.puts = new SpotPuts(port, { ...window, asked: () => this.places.asked() })
    this.voice = new SpotVoice(wait, window.set)
    this.native = new SpotNative(port, window)
    this.holds = new SpotHolds(port.release)
    this.places = new SpotPlaces(port, this.holds, {
      ...window,
      isOpen: (session) => this.isOpen(session),
      brings: (session, hold) => this.brings(session, hold),
    })
    this.turns = new SpotTurns(store, port, wait, {
      ...window,
      used: () => {
        // The words of a new chat went with it; those that wait for one stay as another is asked.
        if (this.sessions.used()) this.fresh.sent()
        // Localix Code goes to it too, as the person does.
        this.here.goes({ session: this.now.session })
      },
      follow: () => this.follow(),
      holds: this.holds,
      told: () => this.touches.told(),
    })
    this.controls = new SpotControls(store, port, { ...window, places: this.places })
    const { speaks } = this.voice
    this.touches = new SpotTouches(port, this.turns, this.coming, { ...window, speaks })
    this.sessions = new SpotSessions(store, () => {
      this.left.only(this.sessions.has)
      for (const id of this.holds.all()) if (!this.sessions.has(id)) this.drop(id)
      this.set({
        session: this.sessions.current(),
        works: this.now.works.filter(({ session }) => this.sessions.has(session)),
      })
      if (this.now.stage === 'open') this.call.came(this.now.session)
      if (this.pending !== null && this.now.session !== null) this.press(this.pending)
    })
    this.mine = mineOf({
      send: (parts) => void this.turns.send(OWN, parts),
      anew: (of) => this.begins(of),
      put: (text) => this.puts.put(text, 'here'),
    })
    this.calls = handsCalled(store, this.places, this.sessions, this.turns)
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

  /** The text of the chip at that address, as its message goes, of the window it went from: it waits for an app that has not
   *  told of itself yet. */
  readonly view = async (address: string): Promise<string | null> =>
    this.turns.went(address).then((went) => went && this.views(went.state, went.at))

  readonly press = (id: DeedId): void => {
    const { look, session } = this.now
    this.pending = session === null ? id : null
    if (look !== null && session !== null) this.turns.press(id)
  }

  /** Every intent of the drawn window goes through here. */
  readonly post = (intent: Intent): void => {
    const own = this.mine[intent.type] as ((intent: Intent) => void) | undefined
    return own === undefined ? this.store.host.post(intent) : own(intent)
  }

  /** The window folds into its corner and nothing is lost: what was answered waits for its place, and
   *  an agent at work goes on. */
  readonly leave = (): void => (shrinks(this.now) ? undefined : this.folds())

  private folds(): void {
    this.voice.keep()
    const works = this.stow()
    this.coming.leaves()
    // Before it is drawn folded, which the shell shows only once the window is left.
    this.port.leave(this.now.desk, true)
    this.clears(works)
  }

  /** No talk stands in the window any more; `next`: what does. */
  private clears(works: readonly Work[], next: Partial<SpotState> = {}): void {
    this.set({ ...NOTHING, turn: this.now.turn + 1, works: without(works, this.taken), ...next })
    this.sight(null)
    this.sessions.leave()
  }

  /** Keeps what the window is at; the stack then, that talk in it. `shares`: another begins in the same window.
   *  What was said until now is a message that was begun here: its voice is kept first. */
  private stow(shares = false): readonly Work[] {
    const { session, look, desk, now, works } = this.now
    this.pending = null
    if (desk === null) return works
    // One nothing was asked in is no chat yet; its words stand in the next new one (`spot-fresh.ts`).
    const isKept = session !== null && !this.sessions.isNew(session)
    const talked = isKept && look !== null && now !== null
    const hold = talked ? this.holds.of(session) : null
    if (talked) this.left.leaves({ session, asked: this.now.asked, look }, hold?.app)
    if (session !== null && hold === null) this.drop(session)
    if (!shares && !this.holds.keeps(desk)) this.port.release(desk)
    if (session === null || hold === null) return this.now.works
    return [...works, workOf(session, hold, !this.turns.isBusy(session))]
  }

  /** The next message begins a chat of its own, of the agent and the model there are. */
  readonly anew = (): void => this.begins(this.sessions.like(this.now.session))

  /** The person is in that project from now on, with a new chat. */
  readonly work = (folder: string): void => this.begins({ project: folder, folder })

  private begins(of: Partial<SpotNow>): void {
    if (this.now.now !== null) this.turnsTo({ ...this.now.now, ...of, session: null })
  }

  /** They go to another chat, over the app in front; a window that is folded opens with it. */
  readonly pick = (session: string): void => {
    const { now, session: own } = this.now
    if (session === own) return
    const placed = this.sessions.placed(session)
    if (now !== null) return this.turnsTo({ ...now, ...placed })
    this.here.goes(placed)
    this.port.open(null, true)
  }

  /** They go back to the chat they wrote in before this one. */
  readonly before = (): void => {
    const last = this.sessions.before()
    if (last !== null) this.pick(last)
  }

  /** Another chat stands in the window; none, a new one. */
  private turnsTo(now: SpotNow): void {
    const { session: last, look, desk, stage, by } = this.now
    this.voice.keep()
    const works = this.stow(true)
    if (last !== null && !this.turns.isBusy(last)) this.holds.rest(last)
    this.here.goes(now)
    this.sessions.leave()
    const asked = now.session === null ? null : (this.left.get(now.session)?.asked ?? OWN)
    this.stands(now, works, { look, desk, stage, by, asked })
  }

  /** The talk goes on in Localix Code's window, which comes in front with it. */
  readonly goesHome = (): void => this.home(true)

  /** The person comes to Localix Code: it shows the chat they were at here, and this window goes to its place there. */
  private home(front: boolean): void {
    const { stage, session, now } = this.now
    const open = stage === 'open' ? session : null
    const goes = this.here.home({ ...this.sessions.leaves(open), asked: front })
    this.taken = goes?.session ?? null
    this.call.home(goes)
    if (goes !== null) this.port.home(goes.session, this.sessions.homeOf(goes.session, now), front)
    if (stage === 'gone') this.set({ works: without(this.now.works, this.taken) })
    else if (goes === null) this.folds()
  }

  /** The chat stands in the window from now on, over the app its agent has opened. */
  private brings(session: SessionId, hold: Hold): void {
    this.here.goes(this.sessions.placed(session))
    // The person was faster, and has opened it over what was there before.
    if (this.isOpen(session)) return this.port.bring(hold.desk)
    this.set({ works: [...without(this.now.works, session), workOf(session, hold, false)] })
    this.coming.brings(hold.desk)
  }

  /** The window is out of sight, its folded button too, until it is opened again. */
  readonly hide = (): void => {
    this.voice.hides()
    if (this.now.stage !== 'gone') this.folds()
    this.set({ away: true })
    this.port.leave(null, false)
  }

  /** The window a talk of the stack is of comes in front, with it. */
  readonly bring = ({ desk }: Work): void => this.port.bring(desk)

  /** The stack says no more of it; the talk stays with its app. */
  readonly dismiss = ({ session }: Work): void => {
    if (!this.now.works.some((each) => each.session === session)) return
    this.drop(session)
    this.set({ works: without(this.now.works, session) })
  }

  /** The chat they are at, to say its words by; null, a new one, or none. */
  readonly chatNow = (): string | null => this.sessions.talked()

  /** The person is at that talk now: what its agent does may take their keys for a moment. */
  readonly isOpen = (session: string): boolean =>
    this.now.stage === 'open' && this.now.session === session

  readonly stop = (): void => {
    for (const stop of this.stops) stop()
    this.fresh.stop()
    this.sessions.stop()
  }

  /** Its agent reaches nothing any more, and asks nothing. */
  private drop(session: SessionId): void {
    dropHandsAsk(session)
    this.holds.drop(session, this.now.desk)
  }

  /** The machine told something: a talk of the stack may be done. */
  private follow(): void {
    this.turns.heard()
    this.turns.asksNoMore()
    this.holds.settle(this.turns.isBusy)
    const works = overIn(this.now.works, this.turns.isBusy)
    if (works === null) return
    const done = works.find(({ ended }, at) => ended && this.now.works[at]?.ended === false)
    this.set({ works })
    if (this.now.stage !== 'open' && done !== undefined) this.coming.ended(done)
  }

  /** The window opens over an app, and goes on with the talk that is the person's now. */
  private open({ desk, from, asked, look, now: told }: SpotOpened): void {
    const there = this.here.now(told)
    const stays = this.call.stays(this.now, there.session)
    // One that still stood is of another app, or its text is just being put in.
    if (stays === null) this.voice.keep()
    const works = this.stow()
    this.taken = null
    this.sessions.leave()
    const stood = works.find((each) => each.desk === from)
    const now = stood === undefined ? there : { ...there, ...this.sessions.placed(stood.session) }
    if (stood !== undefined) this.here.goes(now)
    const { session } = now
    // What an agent has done in the page meanwhile is read as it ended, whatever stands there now.
    const isRead =
      works.some((each) => each.session === session && !each.seen) ||
      (session !== null && this.turns.isBusy(session as SessionId))
    const by = this.coming.opened(asked)
    const askedIn = (at: Look) => this.left.askedIn(session, at, isRead)
    const { held } = this.now
    this.stands(now, works, { stage: 'open', by, desk, look, held, asked: askedIn(look), ...stays })
    this.sight(look)
    this.call.opened(this.now.session)
    this.touches.opened(desk, look, askedIn)
  }

  /** The window as it stands with that chat, or a new one; an agent at work goes on in the hold it began in,
   *  whose parts it has read. */
  private stands(now: SpotNow, works: readonly Work[], next: Partial<SpotState>): void {
    this.sessions.open(now, now.session as SessionId | null)
    const session = this.sessions.current()
    this.set({
      ...NOTHING,
      native: this.now.native,
      drawn: this.now.turn + 1,
      ...next,
      turn: this.now.turn + 1,
      now,
      starting: session !== null && this.turns.isStarting(session),
      session,
      works: without(works, session),
    })
  }

  private readonly told: SpotHears = {
    opened: (opened) => this.open(opened),
    touched: ({ desk }) => this.touches.touched(desk),
    now: ({ now }) => {
      const there = this.here.now(now)
      this.sessions.now(there)
      const { look, session } = this.now
      // A chat that stands here stays, whatever is opened in Localix Code meanwhile.
      if (look !== null && (session === null || this.sessions.isNew(session)))
        this.set({ now: { ...there, session: null } })
    },
    refused: ({ why }) => {
      // What stood in the window is not over: it goes to the stack, where it is found again.
      this.voice.hides()
      this.call.unopened()
      this.clears(this.stow(), { stage: 'refused', why })
      this.coming.refused(why)
    },
    unopened: () => this.call.unopened(),
    pointed: ({ is }) => this.coming.pointed(is),
    held: ({ is }) => this.set({ held: is }),
    home: () => this.home(false),
    // The person is in another app now.
    closed: () => (this.now.seeks ? this.coming.follows() : this.call.along(this.now.stage)),
  }

  private set(next: Partial<SpotState>): void {
    this.now = { ...this.now, ...next }
    const { session } = this.now
    this.fresh.stands(session !== null && this.sessions.isNew(session) ? session : null)
    for (const listener of this.listeners) listener()
  }

  /** The chip that stands in the field from the start, for the person's own words. */
  private sight(look: Look | null): void {
    const sight = look === null ? null : chipOf(look, OWN)
    this.store.host.signal({ type: 'sight', sight })
    this.native.over(this.now.desk, look?.spot.app.id ?? null)
  }
}

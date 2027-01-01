/**
 * The window over other apps while it is open: where the person is, and what was asked in it. Its talk is a
 * chat of Localix Code's, the one that is open there (`spot-here.ts`), and goes on in whichever app the window is
 * opened over next, an agent at work going on meanwhile, in the stack (`Work`); an answer that comes then unfolds
 * it. Come back to Localix Code, the person has it there. What it draws is `spot-window.tsx`.
 */
import type { Intent, SessionId } from '@localix-code/contracts'

import { setPreference } from '../lib/preferences.ts'
import type { PageStore } from '../page/store.ts'
import { SpotApps } from './spot-apps.ts'
import { SpotCallWay } from './spot-call-way.ts'
import { SpotComing } from './spot-coming.ts'
import { isWritten, SpotFresh } from './spot-fresh.ts'
import { SpotHere } from './spot-here.ts'
import { mineOf, type Mine } from './spot-mine.ts'
import type { SpotHears, SpotNow, SpotOpened, SpotPort, SpotTold } from './spot-port.ts'
import { later, SpotSessions, type Later } from './spot-session.ts'
import { NOTHING, overIn, without, type SpotState, type Work } from './spot-state.ts'
import { SpotTouches } from './spot-touches.ts'
import { SpotUnread } from './spot-unread.ts'
import { SpotTurns } from './spot-turns.ts'
import { shrinks, SpotVoice } from './spot-voice.ts'

export class SpotTalk {
  private now = NOTHING
  /** The chat the person has taken back to Localix Code since the window was opened: they read it there. */
  private taken: string | null = null
  private readonly here = new SpotHere()
  private readonly fresh: SpotFresh
  private readonly unread = new SpotUnread()
  readonly apps = new SpotApps()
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
    this.turns = new SpotTurns(store, port, wait, {
      ...window,
      used: () => {
        // The words of a new chat went with it; those that wait for one stay as another is asked.
        if (this.sessions.used()) this.fresh.sent()
        // Localix Code goes to it too, as the person does.
        this.here.goes({ session: this.now.session })
      },
      follow: () => this.follow(),
      apps: this.apps,
    })
    const { speaks } = this.voice
    this.touches = new SpotTouches(this.turns, this.coming, { ...window, speaks })
    this.sessions = new SpotSessions(store, () => {
      this.apps.only(this.sessions.has)
      this.set({
        session: this.sessions.current(),
        works: this.now.works.filter(({ session }) => this.sessions.has(session)),
      })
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
    const works = this.stow()
    // Before it is drawn folded, which the shell shows only once the window is left.
    this.port.leave(this.now.opening, 'folds')
    const { current } = this.now
    this.set({
      ...NOTHING,
      ...this.unread.now,
      came: null,
      current,
      turn: this.now.turn + 1,
      works: without(works, this.taken),
    })
    this.sessions.leave()
  }

  /** The stack with the talk the window is at in it. What was said until now is a message that was begun here: its
   *  voice is kept first. */
  private stow(): readonly Work[] {
    const { session, works } = this.now
    const app = session === null ? null : this.apps.of(session)
    // One nothing was asked in here is of no app, and stands in Localix Code's list alone.
    if (session === null || app === null) return works
    const ended = !this.turns.isBusy(session)
    return [...works, { session, app, ended, seen: ended }]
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
    const { opening, app, stage, by } = this.now
    this.voice.keep()
    const works = this.stow()
    this.here.goes(now)
    this.sessions.leave()
    this.stands(now, works, { opening, app, stage, by })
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
    this.unread.readsAll()
    this.set(this.unread.now)
    if (stage === 'gone') this.set({ works: without(this.now.works, this.taken) })
    else if (goes === null) this.folds()
  }

  /** The window is out of sight, its folded button too, until it is opened again. */
  readonly hide = (): void => {
    this.voice.hides()
    if (this.now.stage !== 'gone') this.folds()
    this.set({ away: true })
    this.port.leave(null, 'goes')
  }

  /** The app a talk of the stack was asked in comes in front, with it. */
  readonly bring = ({ app, session }: Work): void => this.port.bring(app, session)

  /** The chat they are at, to say its words by; null, a new one, or none. */
  readonly chatNow = (): string | null => this.sessions.talked()

  readonly stop = (): void => {
    for (const stop of this.stops) stop()
    this.fresh.stop()
    this.sessions.stop()
  }

  /** The machine told something: a talk of the stack may be done. */
  private follow(): void {
    this.turns.heard()
    if (this.unread.hears(this.store.snapshot().view.sessions, this.now.session))
      this.set(this.unread.now)
    const works = overIn(this.now.works, this.turns.isBusy)
    if (works !== null) this.set({ works })
  }

  /** The window opens over an app, and goes on with the talk that is the person's now. */
  private open({ opening, from, asked, app, now: told }: SpotOpened): void {
    const there = this.here.now(told)
    const stays = this.call.stays(this.now, there.session)
    // One that still stood was over another app.
    if (stays === null) this.voice.keep()
    const works = this.stow()
    this.taken = null
    this.sessions.leave()
    const stood = works.find(({ session }) => session === from)
    const now = stood === undefined ? there : { ...there, ...this.sessions.placed(stood.session) }
    if (stood !== undefined) this.here.goes(now)
    const by = this.coming.opened(asked)
    const { held } = this.now
    this.stands(now, works, { stage: 'open', by, opening, app, held, ...stays })
    this.call.opened(this.now.session)
  }

  /** The window as it stands with that chat, or a new one. */
  private stands(now: SpotNow, works: readonly Work[], next: Partial<SpotState>): void {
    this.sessions.open(now, now.session as SessionId | null)
    const session = this.sessions.current()
    const turn = this.now.turn + 1
    // It may have to be fetched first, and is before them all the same.
    this.unread.reads(now.session)
    this.set({
      ...NOTHING,
      ...this.unread.now,
      current: session ?? now.session,
      drawn: turn,
      ...next,
      turn,
      now,
      starting: session !== null && this.turns.isStarting(session),
      session,
      works: without(works, session),
    })
  }

  private readonly told: SpotHears = {
    opened: (opened) => this.open(opened),
    touched: ({ opening }) => this.touches.touched(opening),
    now: ({ now }) => {
      const there = this.here.now(now)
      this.sessions.now(there)
      this.set({ current: there.session })
      const { stage, session } = this.now
      // A chat that stands here stays, whatever is opened in Localix Code meanwhile.
      if (stage === 'open' && (session === null || this.sessions.isNew(session)))
        this.set({ now: { ...there, session: null } })
    },
    unopened: () => this.call.unopened(),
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

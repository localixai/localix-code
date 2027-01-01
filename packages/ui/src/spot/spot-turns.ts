/**
 * What is asked in the window over other apps and whether its agent is at it: a message goes with what
 * the app shows, a picture of it where the button needs one, and from then on the talk is held by the
 * app it was asked in. An agent may have to be started first, so one just asked counts as at work.
 */
import { sessionId } from '@localix-code/contracts'
import type { DraftPart, SessionId } from '@localix-code/contracts'

import { newPromptKey } from '../lib/prompt-key.ts'
import { BUSY } from '../lib/session-facts.ts'
import type { PageStore } from '../page/store.ts'
import type { DeedId } from './deeds.ts'
import { DEEDS } from './deeds.ts'
import { shrinkCall } from '../voice/call.ts'
import { dropHandsAsk, handsAsksNow } from './hands-ask.ts'
import { bringsText, hasBegun } from './result.ts'
import type { SpotHolds } from './spot-holds.ts'
import type { SpotPort } from './spot-port.ts'
import type { Spot } from './spot.ts'
import { chipOf } from './spot-scope.ts'
import type { Later } from './spot-session.ts'
import type { SpotState } from './spot-state.ts'
import { deedOf, PICTURED, pictureOf } from './spot-view.ts'

/** How long an agent may take to begin. */
const STARTS_MS = 30_000

/** The most messages whose text the page may still ask for. */
const GOING = 32

/** The chip's address for the person's own words; a deed's is its id. */
export const OWN = 'own'

interface Window {
  readonly state: () => SpotState
  readonly set: (next: Partial<SpotState>) => void
  /** Something is asked in the session of the window: it is a talk from now. */
  readonly used: () => void
  /** The agents are looked at anew: one of them may be done. */
  readonly follow: () => void
  readonly holds: SpotHolds
  /** The window as it is now, once the app under it has told of itself. */
  readonly told: () => Promise<SpotState>
}

/** A message that went from the window: what was asked, and the window it was asked in. */
export interface Went {
  readonly at: DeedId | typeof OWN
  readonly state: SpotState
}

const PNG = 'data:image/png;base64,'
/** The picture in an address; null, it is of another kind. */
const pngOf = (address: string): string | null =>
  address.startsWith(PNG) ? address.slice(PNG.length) : null

export class SpotTurns {
  /** Asked, and its agent has not begun yet: with how much the talk held as it was asked. */
  private readonly starting = new Map<SessionId, number>()
  /** Chats whose agent asks something of an app just now: at work, though the page may not have them yet. */
  private readonly calling = new Map<SessionId, number>()
  /** The hold on the app something was asked over last. */
  sentOver: number | null = null
  /** The last messages, by their chip's address: each keeps the window it went from, which may be left, or be over an app that
   *  is none of the message's business, before the page asks for its text. */
  private readonly going = new Map<string, Promise<Went>>()
  private count = 0

  constructor(
    private readonly store: PageStore,
    private readonly port: SpotPort,
    private readonly wait: Later,
    private readonly window: Window,
  ) {}

  /** Its agent is at work, or about to be. */
  readonly isBusy = (id: SessionId): boolean => {
    const chat = this.store.snapshot().view.open[id]
    if (chat?.open !== 'live' && this.calling.has(id)) return true
    return BUSY[chat?.turn.state ?? 'idle'] || this.isStarting(id)
  }

  /** The machine's own list says that its turn is over, though a call of it may wait here still. */
  private isOver(id: SessionId): boolean {
    const row = this.store.snapshot().view.sessions.find((one) => one.id === id)
    return row !== undefined && !BUSY[row.turn] && !this.isStarting(id)
  }

  /** What the hands ask goes with the turn that asked: over or stopped, it needs no answer, in whichever chat and with no app open for it. */
  asksNoMore(): void {
    for (const { chat } of handsAsksNow()) {
      const id = sessionId(chat)
      if (id !== null && (!this.isBusy(id) || this.isOver(id))) dropHandsAsk(id)
    }
  }

  /** Its agent asks something of an app, until the returned call: `last`, that has completed what was asked. */
  calls(id: SessionId): (last: boolean) => void {
    this.calling.set(id, (this.calling.get(id) ?? 0) + 1)
    this.finishes(id, false)
    return (last) => {
      this.finishes(id, last)
      const left = (this.calling.get(id) ?? 1) - 1
      if (left > 0) this.calling.set(id, left)
      else this.calling.delete(id)
    }
  }

  private finishes(id: SessionId, is: boolean): void {
    const { finished } = this.window.state()
    if (is) this.window.set({ finished: id })
    else if (finished === id) this.window.set({ finished: null })
  }

  readonly isStarting = (id: SessionId): boolean => this.starting.has(id)

  /** The answer to the person's own words has a text for an app. */
  brings(): boolean {
    const { asked, session } = this.window.state()
    if (asked !== OWN || session === null) return false
    const talk = this.store.snapshot().view.open[session]
    return talk !== undefined && bringsText(talk.items)
  }

  /** The machine told something: those that were waited for may have begun. */
  heard(): void {
    const { open } = this.store.snapshot().view
    for (const [id, held] of this.starting) if (hasBegun(open[id], held)) this.begun(id)
    const { finished } = this.window.state()
    if (finished !== null && !this.isBusy(finished)) this.finishes(finished, false)
  }

  /** The message whose chip has that address; null, none went with it. */
  async went(address: string): Promise<Went | null> {
    return (await this.going.get(address)) ?? null
  }

  /** The message with its app's chip addressed to the window as it stands: the page asks for the text by that. */
  private goes(at: Went['at'], parts: readonly DraftPart[]): readonly DraftPart[] {
    const address = `${at}:${(this.count += 1)}`
    this.going.set(
      address,
      this.window.told().then((state) => ({ at, state })),
    )
    const [oldest] = this.going.keys()
    if (this.going.size > GOING && oldest !== undefined) this.going.delete(oldest)
    return parts.map((part) =>
      'ref' in part && 'at' in part.ref ? { ...part, ref: { ...part.ref, at: address } } : part,
    )
  }

  /** A button is pressed: a message with its words, the app its chip. */
  press(id: DeedId): void {
    const { look } = this.window.state()
    if (look === null) return
    if (DEEDS[id].gives === 'finds') return this.finds()
    void this.send(id, [
      { kind: 'ref', ref: chipOf(look, id) },
      // The chip stands in the line as a word does.
      { kind: 'text', text: ` ${DEEDS[id].label}` },
    ])
  }

  /** The app's commands are looked through here, by no agent, and the session stands open for it. */
  private finds(): void {
    const { set } = this.window
    shrinkCall(false)
    set({ finds: { asked: () => set({ finds: null }) } })
  }

  async send(at: DeedId | typeof OWN, parts: readonly DraftPart[]): Promise<void> {
    const { state, set, used, follow, holds } = this.window
    const { look, turn, desk } = state()
    if (look === null || desk === null) return
    const picture = deedOf(at)?.sees === 'picture' ? await this.port.shot(desk) : null
    const first = picture === null ? null : PICTURED[picture.kind]
    if (first !== null) return set({ note: first })
    const { session } = state()
    if (turn !== state().turn || session === null) return
    used()
    holds.point(session, { desk, app: look.spot.app })
    void this.isFrom(session, desk, look.spot.app)
    this.starting.set(session, this.store.snapshot().view.open[session]?.items.length ?? 0)
    // One that never says it has begun has failed, and the chat says why.
    this.wait(() => {
      this.begun(session)
      follow()
    }, STARTS_MS)
    set({ asked: at, starting: true, finished: null, note: null, fell: null, kept: null })
    this.sentOver = desk
    const all = [...this.goes(at, parts), ...pictureOf(picture)]
    this.store.host.post({ type: 'prompt', session, key: newPromptKey(), parts: all })
  }

  /**
   * A session begun over an app is that app's on every device, and goes along as it is asked from the
   * next one; one of Localix Code's own that is only taken along stays its agent's.
   */
  private async isFrom(session: SessionId, desk: number, app: Spot['app']): Promise<void> {
    const { open, sessions } = this.store.snapshot().view
    const known = sessions.find(({ id }) => id === session)?.app
    const isNew = (open[session]?.items.length ?? 0) === 0
    if (known?.id === app.id || (known === undefined && !isNew)) return
    const picture = await this.port.icon(desk).then(pngOf, () => null)
    const { id, name } = app
    this.store.host.post({ type: 'session.app', session, app: { id, name }, picture })
  }

  private begun(id: SessionId): void {
    this.starting.delete(id)
    const { starting, session } = this.window.state()
    if (starting && session === id) this.window.set({ starting: false })
  }
}

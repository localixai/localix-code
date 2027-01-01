/**
 * The chats of the window over other apps: the very ones of Localix Code, in the same list. It stands with
 * one that is there, or with a new one, made in the folder and with the agent and model of what is open. A new
 * one is always made ahead, so the window opens on a chat that can be asked at once; localixd lists it
 * from its first message, so one that nothing was asked in is nobody's.
 */
import type { ChatStart, SessionId } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import { beginsWithMac } from '../wing/mac-chats.ts'
import { startsOf } from '../wing/open-now.ts'
import { isWritten } from './spot-fresh.ts'
import type { SpotNow } from './spot-port.ts'

/** How long a session may take to be made before it is asked for again. */
const MADE_MS = 15_000

export type Later = (run: () => void, ms: number) => () => void

export const later: Later = (run, ms) => {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

const connected = (store: PageStore): boolean => store.snapshot().view.connection.phase === 'ready'

/** Asks for a chat of what is open; it comes as the page's route. */
function askFor(store: PageStore, { options, harness, folder: cwd }: SpotNow): void {
  const start: ChatStart = { options }
  const at = { harness: harness === null ? null : harnessId(harness), cwd }
  store.host.post({ type: 'session.new', ...at, prompt: null, model: null, start })
}

/** What a new chat is made of: which one is open says nothing of it. */
const madeOf = ({ folder, harness, options }: SpotNow): string =>
  JSON.stringify([folder, harness, options])

export class SpotSessions {
  /** The chats that were here: none of them is one just made. */
  private readonly known = new Set<SessionId>()
  private wanted: SpotNow | null = null
  /** The one made ahead, and of what. */
  private spare: SessionId | null = null
  private made = ''
  /** When the next one was asked for; null, none is on its way. */
  private asked: number | null = null
  /** The one that is talked in now, and that it was seen here. */
  private talk: SessionId | null = null
  private wasOpen = false
  private readonly unfollow: () => void

  constructor(
    private readonly store: PageStore,
    private readonly changed: () => void,
  ) {
    this.unfollow = store.subscribe(() => this.heard())
  }

  /** The chat of the window now; null while it is still being made. */
  current(): SessionId | null {
    return this.talk ?? this.spare
  }

  /** The one that is talked in; null, a new one is there, or none. */
  talked(): SessionId | null {
    return this.talk
  }

  /** Nothing was asked in it yet. */
  readonly isNew = (id: SessionId): boolean => id === this.spare

  /** Whether it is there still, as far as anybody said. */
  readonly has = (id: SessionId): boolean => {
    const { open, sessions, listing } = this.store.snapshot().view
    if (listing !== 'complete' || !connected(this.store)) return true
    return id === this.spare || open[id] !== undefined || sessions.some((row) => row.id === id)
  }

  /** Its folder, where that is known. */
  private folderOf(id: string): string | null {
    const { open, sessions } = this.store.snapshot().view
    const at = sessionId(id)
    const known = sessions.find((row) => row.id === id) ?? (at === null ? undefined : open[at])
    return known === undefined || known.cwd === '' ? null : known.cwd
  }

  /** What a new chat is made of to be of the same agent and model as that one; nothing known of it, nothing. */
  like(id: SessionId | null): Partial<SpotNow> {
    const chat = id === null ? undefined : this.store.snapshot().view.open[id]
    if (chat === undefined) return {}
    return { harness: chat.harness?.id ?? null, options: startsOf(chat.options) }
  }

  /** A chat with the project it is in. */
  placed(session: string): Partial<SpotNow> & { readonly session: string } {
    const folder = this.folderOf(session)
    return { session, ...(folder === null ? {} : { project: folder, folder }) }
  }

  /** How the window with that chat goes to Localix Code: a new one is none yet, but may have words in it. */
  leaves(open: SessionId | null): { readonly talk: SessionId | null; readonly written: boolean } {
    if (open === null) return { talk: null, written: false }
    return this.isNew(open)
      ? { talk: null, written: isWritten(this.store.host, open) }
      : { talk: open, written: false }
  }

  /** The folder Localix Code shows it in; a new one is of what is open here. */
  homeOf(session: string | null, now: SpotNow | null): string {
    return (session === null ? now?.folder : this.folderOf(session)) ?? ''
  }

  /** The chat they wrote in last, but for the window's own; null, there is no other. */
  before(): SessionId | null {
    const rows = this.store.snapshot().view.sessions.filter(({ id }) => id !== this.current())
    return rows.toSorted((a, b) => b.orderAt - a.orderAt)[0]?.id ?? null
  }

  /** What is open changed. */
  now(now: SpotNow): void {
    this.wanted = now
    this.make()
  }

  /** The window opens with the chat `on`, or, null, with a new one. */
  open(now: SpotNow, on: SessionId | null): void {
    this.wanted = now
    this.talk = on === this.spare ? null : on
    if (this.talk !== null) this.reach(this.talk, now.folder)
    this.make()
    this.changed()
  }

  /** Has the chat here, with all that was said in it. */
  reach(id: SessionId, cwd: string): void {
    this.known.add(id)
    this.wasOpen = this.store.snapshot().view.open[id] !== undefined
    this.store.host.post({ type: 'session.open', id, cwd })
    this.store.host.post({ type: 'route', route: { kind: 'session', session: id } })
  }

  /** Something is asked in it: it is a chat from now, and the next one is another. Whether it was a new one. */
  used(): boolean {
    if (this.talk !== null || this.spare === null) return false
    this.talk = this.spare
    beginsWithMac(this.talk)
    this.wasOpen = true
    this.spare = null
    return true
  }

  leave(): void {
    this.talk = null
    // The next one is made while nobody waits for it.
    this.make()
    this.changed()
  }

  stop(): void {
    this.unfollow()
    this.drop()
  }

  /** One that was here and is no more was deleted, here or in Localix Code. */
  private follow(): void {
    if (this.talk === null) return
    const is = this.store.snapshot().view.open[this.talk] !== undefined
    const isGone = this.wasOpen && !is && !this.has(this.talk)
    this.wasOpen ||= is
    if (!isGone) return
    this.talk = null
    this.changed()
  }

  /** The one made ahead is of what is open no more. */
  private drop(): void {
    if (this.spare !== null) this.store.host.post({ type: 'session.delete', id: this.spare })
    this.spare = null
  }

  private make(): void {
    // While one is talked in the next can wait: the agent is at work.
    if (this.wanted === null || this.talk !== null || !connected(this.store)) return
    if (this.asked !== null && Date.now() - this.asked < MADE_MS) return
    const of = madeOf(this.wanted)
    if (this.spare !== null && this.made === of) return
    const had = this.spare !== null
    this.drop()
    this.made = of
    this.asked = Date.now()
    askFor(this.store, this.wanted)
    // Nothing is asked in one that is gone.
    if (had) this.changed()
  }

  private heard(): void {
    if (!connected(this.store)) {
      // What was asked for went with the connection; what was made stays, and opens again.
      this.asked = null
      return
    }
    this.follow()
    const { route, view } = this.store.snapshot()
    const came = this.asked !== null && 'session' in route ? route.session : null
    if (came !== null && !this.known.has(came) && view.open[came]) {
      this.known.add(came)
      this.asked = null
      this.spare = came
      // One of what was open before is nobody's: another is made in its place.
      if (this.wanted === null || this.made === madeOf(this.wanted)) this.changed()
      else this.drop()
    }
    this.make()
  }
}

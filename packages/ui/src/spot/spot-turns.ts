/**
 * What is asked in the window over other apps and whether its agent is at it: from a message on the talk is
 * of the app it was asked in. An agent may have to be started first, so one just asked counts as at work.
 */
import type { ContextRef, DraftPart, SessionId, SessionView } from '@localix-code/contracts'

import { newPromptKey } from '../lib/prompt-key.ts'
import { BUSY } from '../lib/session-facts.ts'
import type { PageStore } from '../page/store.ts'
import { ALOUD_ASK, isHeardAloud } from '../voice/aloud-ask.ts'
import type { SpotApps } from './spot-apps.ts'
import type { SpotApp, SpotPort } from './spot-port.ts'
import type { Later } from './spot-session.ts'
import type { SpotState } from './spot-state.ts'

/** How long an agent may take to begin. */
const STARTS_MS = 30_000

interface Window {
  readonly state: () => SpotState
  readonly set: (next: Partial<SpotState>) => void
  /** Something is asked in the session of the window: it is a talk from now. */
  readonly used: () => void
  /** The agents are looked at anew: one of them may be done. */
  readonly follow: () => void
  readonly apps: SpotApps
}

const PNG = 'data:image/png;base64,'
/** The picture in an address; null, it is of another kind. */
const pngOf = (address: string): string | null =>
  address.startsWith(PNG) ? address.slice(PNG.length) : null

/** What goes with a message whose answer is heard: how to begin one (`voice/aloud-ask.ts`), as a chip of its own. */
const ALOUD: ContextRef = { kind: 'view', at: 'aloud', label: 'On a call' }

/** The text of a chip of this window's messages, as the page asks for it; null, it has none such. */
export const chipText = (at: string): Promise<string | null> =>
  Promise.resolve(at === ALOUD.at ? ALOUD_ASK : null)

/** Whether an agent has begun on what it was asked when the talk held that many items. One that is
 *  quick is done by the time the page hears of it: its answer says so. */
function hasBegun(session: SessionView | undefined, held: number): boolean {
  if (session === undefined) return false
  const last = session.items.at(-1)
  const isAnswered = session.items.length > held && last !== undefined && !('echo' in last)
  return BUSY[session.turn.state] || isAnswered
}

export class SpotTurns {
  /** Asked, and its agent has not begun yet: with how much the talk held as it was asked. */
  private readonly starting = new Map<SessionId, number>()

  constructor(
    private readonly store: PageStore,
    private readonly port: SpotPort,
    private readonly wait: Later,
    private readonly window: Window,
  ) {}

  /** Its agent is at work, or about to be. */
  readonly isBusy = (id: SessionId): boolean =>
    BUSY[this.store.snapshot().view.open[id]?.turn.state ?? 'idle'] || this.isStarting(id)

  readonly isStarting = (id: SessionId): boolean => this.starting.has(id)

  /** The machine told something: those that were waited for may have begun. */
  heard(): void {
    const { open } = this.store.snapshot().view
    for (const [id, held] of this.starting) if (hasBegun(open[id], held)) this.begun(id)
  }

  /** A message goes from the window. */
  send(parts: readonly DraftPart[]): void {
    const { state, set, used, follow, apps } = this.window
    const { app, session } = state()
    if (session === null) return
    used()
    if (app !== null) {
      apps.point(session, app)
      void this.isFrom(session, app)
    }
    const { open, voice } = this.store.snapshot().view
    this.starting.set(session, open[session]?.items.length ?? 0)
    // One that never says it has begun has failed, and the chat says why.
    this.wait(() => {
      this.begun(session)
      follow()
    }, STARTS_MS)
    set({ starting: true, fell: null })
    const all = isHeardAloud(session, voice)
      ? [{ kind: 'ref', ref: ALOUD } as const, ...parts]
      : parts
    this.store.host.post({ type: 'prompt', session, key: newPromptKey(), parts: all })
  }

  /**
   * A session begun over an app is that app's on every device, and goes along as it is asked from the
   * next one; one of Localix Code's own that is only taken along stays its agent's.
   */
  private async isFrom(session: SessionId, app: SpotApp): Promise<void> {
    const { open, sessions } = this.store.snapshot().view
    const known = sessions.find(({ id }) => id === session)?.app
    const isNew = (open[session]?.items.length ?? 0) === 0
    if (known?.id === app.id || (known === undefined && !isNew)) return
    const picture = await this.port.icon(app).then(pngOf, () => null)
    this.store.host.post({ type: 'session.app', session, app, picture })
  }

  private begun(id: SessionId): void {
    this.starting.delete(id)
    const { starting, session } = this.window.state()
    if (starting && session === id) this.window.set({ starting: false })
  }
}

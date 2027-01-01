/**
 * What the person speaks to, a call or a message, comes to the window over other apps with them, from Localix Code's or from the
 * app before, and goes back there with them. It is taken only once the window stands over their app: until then it goes on
 * where it was.
 */
import type { SessionId } from '@localix-code/contracts'

import type { Handed } from '../voice/call.ts'
import { hearHanded, shrinkCall } from '../voice/call.ts'
import { handVoice, isSpokenTo, takeVoice } from '../voice/recording.ts'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'
import type { SpotComing } from './spot-coming.ts'
import type { SpotHere } from './spot-here.ts'
import type { SpotNow } from './spot-port.ts'
import type { Later, SpotSessions } from './spot-session.ts'
import type { SpotState } from './spot-state.ts'

/** The window opens over their app by then, or not at all; and Localix Code has the voice. */
const GOES_MS = 3000

export class SpotCallWay {
  private coming: { readonly handed: Handed; readonly at: number } | null = null
  /** The window is open for what comes, and has no session for it yet. */
  private waits = false
  private crossing = false
  private wentHome = 0
  readonly stop: () => void

  constructor(
    here: Pick<SpotHere, 'goes'>,
    private readonly sessions: Pick<SpotSessions, 'placed' | 'talked' | 'current'>,
    private readonly opens: Pick<SpotComing, 'goesAlong' | 'crosses'>,
    private readonly window: { readonly leave: () => void; readonly wait: Later },
  ) {
    this.stop = hearHanded('away', (handed) => {
      this.wentHome = 0
      this.crossing = false
      const { chat } = handed
      this.coming = { handed, at: Date.now() }
      this.waits = false
      opens.goesAlong(() => {
        if (this.coming?.handed !== handed || !handed.current()) return false
        here.goes(chat === null ? { session: null } : sessions.placed(chat))
        return true
      })
    })
  }

  /** The person went to yet another app: the window goes there too with what they speak to, a call as its card, and folds
   *  where that is nothing, or Localix Code has it now. One that only says why it could not open folds in either case, by the shortcut
   *  too, and comes back with a call where it can. */
  along(stage: SpotState['stage']): void {
    if (!isSpokenTo() || Date.now() - this.wentHome < GOES_MS) return this.window.leave()
    shrinkCall(true)
    if (stage === 'refused') {
      this.window.leave()
      return this.opens.goesAlong()
    }
    this.crossing = true
    this.opens.crosses()
  }

  /** What of the window stays as it opens over another app with that chat: the whole of it, where they speak in it. */
  stays(now: SpotState, chat: string | null): Pick<SpotState, 'drawn' | 'speaks'> | null {
    const isSame = now.stage === 'open' && chat === this.sessions.talked()
    if (!this.crossing || !isSame || !isSpokenTo()) return null
    this.crossing = false
    return { drawn: now.drawn, speaks: now.speaks }
  }

  /** The window is open with that session. */
  opened(session: SessionId | null): void {
    this.crossing = false
    this.waits = false
    const { coming } = this
    if (coming === null) return
    if (session === null) return this.awaits(coming.handed)
    this.coming = null
    const { chat } = coming.handed
    const isLate = Date.now() - coming.at > GOES_MS
    if (isLate || (chat !== null && chat !== session)) return coming.handed.cannot()
    const here = () => this.wentHome === 0 && this.sessions.current() === session
    takeVoice(coming.handed, session, here, true)
  }

  /** The next new chat is still being made: with it the call comes, or stays where it was. */
  private awaits(handed: Handed): void {
    this.waits = true
    this.window.wait(() => {
      if (this.waits && this.coming?.handed === handed) this.unopened()
    }, GOES_MS)
  }

  /** That session is there now, in the open window. */
  came(session: SessionId | null): void {
    if (this.waits && session !== null) this.opened(session)
  }

  /** The window does not open over this app: what was to come goes on nowhere out of sight. */
  unopened(): void {
    this.waits = false
    this.coming?.handed.cannot()
    this.coming = null
  }

  /** The person is at Localix Code, which goes to that chat; null, it shows what it has. */
  home(goes: Pick<SpotNow, 'session'> | null): void {
    this.coming = null
    this.crossing = false
    this.wentHome = Date.now()
    handVoice('home', goes === null ? null : (goes.session ?? NEW_CHAT_DRAFT))
  }
}

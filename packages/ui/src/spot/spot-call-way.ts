/**
 * What the person speaks to, a call or a message, comes to the window over other apps with them, from Localix Code's or from the
 * app before, and goes back there with them. It is taken only once the window stands over their app: until then it goes on
 * where it was.
 */
import type { SessionId } from '@localix-code/contracts'

import type { Handed } from '../voice/call.ts'
import { callNow, hearHanded, shrinkCall, takeCall } from '../voice/call.ts'
import { handVoice, isSpokenTo, recordsOn } from '../voice/recording.ts'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'
import type { SpotComing } from './spot-coming.ts'
import type { SpotHere } from './spot-here.ts'
import type { SpotNow } from './spot-port.ts'
import type { SpotSessions } from './spot-session.ts'
import type { SpotState } from './spot-state.ts'

/** The window opens over their app by then, or not at all; and Localix Code has the voice. */
const GOES_MS = 3000

export class SpotCallWay {
  private coming: { readonly handed: Handed; readonly at: number } | null = null
  private wentHome = 0
  readonly stop: () => void

  constructor(
    here: Pick<SpotHere, 'goes'>,
    private readonly sessions: Pick<SpotSessions, 'placed' | 'talked'>,
    private readonly opens: Pick<SpotComing, 'goesAlong' | 'crosses'>,
    private readonly folds: () => void,
  ) {
    this.stop = hearHanded('away', (handed) => {
      const { chat } = handed
      this.coming = { handed, at: Date.now() }
      here.goes(chat === null ? { session: null } : sessions.placed(chat))
      opens.goesAlong()
    })
  }

  /** The person went to yet another app: the window goes there too with what they speak to, a call as its card, and folds
   *  where that is nothing, or Localix Code has it now. */
  along(): void {
    if (!isSpokenTo() || Date.now() - this.wentHome < GOES_MS) return this.folds()
    shrinkCall(true)
    this.coming = { handed: { call: callNow(), chat: null }, at: Date.now() }
    this.opens.crosses()
  }

  /** What of the window stays as it opens over another app with that chat: the whole of it, where they speak in it. */
  stays(now: SpotState, chat: string | null): Pick<SpotState, 'drawn' | 'speaks'> | null {
    const isSame = now.stage === 'open' && chat === this.sessions.talked()
    if (this.coming === null || !isSame || !isSpokenTo()) return null
    this.coming = null
    return { drawn: now.drawn, speaks: now.speaks }
  }

  /** The window is open with that session. */
  opened(session: SessionId | null): void {
    const { coming } = this
    this.coming = null
    if (coming === null || session === null || Date.now() - coming.at > GOES_MS) return
    const { call } = coming.handed
    if (call === null) recordsOn(session)
    else takeCall({ ...call, session, small: true })
  }

  /** The person is at Localix Code, which goes to that chat; null, it shows what it has. */
  home(goes: Pick<SpotNow, 'session'> | null): void {
    this.wentHome = Date.now()
    handVoice('home', goes === null ? null : (goes.session ?? NEW_CHAT_DRAFT))
  }
}

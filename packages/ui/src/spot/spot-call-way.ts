/**
 * A call that comes to the window over other apps with the person, from Localix Code's, and goes back there with them. It is
 * taken only once the window stands over their app: until then it goes on where it was.
 */
import type { SessionId } from '@localix-code/contracts'

import type { Handed } from '../voice/call.ts'
import { callNow, giveCall, hearCalls, takeCall } from '../voice/call.ts'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'
import type { SpotComing } from './spot-coming.ts'
import type { SpotHere } from './spot-here.ts'
import type { SpotNow } from './spot-port.ts'
import type { SpotSessions } from './spot-session.ts'

/** The window opens over their app by then, or not at all. */
const OPENS_MS = 3000

export class SpotCallWay {
  private coming: { readonly handed: Handed; readonly at: number } | null = null
  readonly stop: () => void

  constructor(
    here: Pick<SpotHere, 'goes'>,
    sessions: Pick<SpotSessions, 'placed'>,
    coming: Pick<SpotComing, 'goesAlong'>,
  ) {
    this.stop = hearCalls('away', (handed) => {
      const { chat } = handed
      this.coming = { handed, at: Date.now() }
      here.goes(chat === null ? { session: null } : sessions.placed(chat))
      coming.goesAlong()
    })
  }

  /** The window is open with that session. */
  opened(session: SessionId | null): void {
    const { coming } = this
    this.coming = null
    if (coming === null || session === null || Date.now() - coming.at > OPENS_MS) return
    takeCall({ ...coming.handed.call, session, small: true })
  }

  /** The person is at Localix Code, which goes to that chat; null, it shows what it has. */
  home(goes: Pick<SpotNow, 'session'> | null): void {
    if (callNow() === null) return
    giveCall('home', goes === null ? null : (goes.session ?? NEW_CHAT_DRAFT))
  }
}

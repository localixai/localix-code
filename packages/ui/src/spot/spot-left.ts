/**
 * What the window over other apps was at in each chat as it was left (`spot-kept.ts`): what was asked
 * there, of what, and in which app, so it stands again as the person comes back. The chat itself is
 * Localix Code's and is kept there; this goes with the window.
 */
import type { SessionId } from '@localix-code/contracts'

import type { KeptTalk } from './spot-kept.ts'
import { answers, isStill } from './spot-kept.ts'
import type { Look } from './spot-port.ts'
import type { Asked } from './spot-state.ts'

/** Past so many the one left longest ago is only a chat. */
const LEFT_MOST = 24

export class SpotLeft {
  private readonly kept = new Map<string, KeptTalk>()

  readonly get = (session: string): KeptTalk | undefined => this.kept.get(session)

  /** The chat is left as it stands; `app`: the one its agent works in, else the one it was asked in. */
  leaves(at: Pick<KeptTalk, 'session' | 'asked' | 'look'>, app: KeptTalk['app'] | undefined): void {
    const was = app ?? this.get(at.session)?.app ?? at.look.spot.app
    this.keep({ ...at, app: was, left: Date.now() })
  }

  /** What was asked last in the chat, as the window opens with it over `look`; null, that is not of what stands there now, and
   *  the window offers what can be done. `isRead`: it stands whatever is there. */
  askedIn(session: string | null, look: Look, isRead: boolean): Asked | null {
    const talk = session === null ? undefined : this.get(session)
    const stands = talk !== undefined && answers(talk, look, isStill(talk, Date.now()))
    return isRead || stands ? (talk?.asked ?? 'own') : null
  }

  private keep(talk: KeptTalk): void {
    this.kept.delete(talk.session)
    this.kept.set(talk.session, talk)
    const [oldest] = this.kept.keys()
    if (this.kept.size > LEFT_MOST && oldest !== undefined) this.kept.delete(oldest)
  }

  /** Those that are no more go. */
  only(is: (session: SessionId) => boolean): void {
    for (const { session } of this.kept.values()) if (!is(session)) this.kept.delete(session)
  }
}

/**
 * The app each talk of the window over other apps was asked in last: by its picture the talk stands in the
 * corner of the screen and in the list of chats, and a press there goes back to it.
 */
import type { SessionId } from '@localix-code/contracts'

import type { SpotApp } from './spot-port.ts'

export class SpotApps {
  private readonly now = new Map<SessionId, SpotApp>()

  /** Null, it is in none. */
  readonly of = (session: string): SpotApp | null => this.now.get(session as SessionId) ?? null

  /** It was asked there. */
  point(session: SessionId, app: SpotApp): void {
    this.now.set(session, app)
  }

  /** It is in no app any more. */
  drop(session: SessionId): void {
    this.now.delete(session)
  }

  /** Those that are no more go. */
  only(is: (session: SessionId) => boolean): void {
    for (const session of this.now.keys()) if (!is(session)) this.now.delete(session)
  }
}

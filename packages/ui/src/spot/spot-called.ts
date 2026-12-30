/**
 * An agent's hands at work for a chat that is in no window here, but in Localix Code's: the session is reached for as long as
 * they are, so that what they ask of the person is asked, and what they open in an app comes with its chat.
 */
import { sessionId } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import type { SpotPlaces } from './spot-places.ts'
import type { SpotSessions } from './spot-session.ts'
import type { SpotTurns } from './spot-turns.ts'

/** An agent of that chat asks something of an app, until the returned call: a chat `seen` in Localix Code comes along with
 *  what it opens. */
export const handsCalled =
  (
    store: PageStore,
    places: Pick<SpotPlaces, 'sees'>,
    sessions: Pick<SpotSessions, 'reach'>,
    turns: Pick<SpotTurns, 'calls'>,
  ) =>
  (chat: string, folder: string, seen: boolean): ((last: boolean) => void) => {
    const session = sessionId(chat)
    if (session === null) return () => undefined
    places.sees(chat, seen)
    if (store.snapshot().view.open[session] === undefined) sessions.reach(session, folder)
    const ends = turns.calls(session)
    return (last) => {
      ends(last)
      places.sees(chat, false)
    }
  }

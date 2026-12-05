/**
 * Plays what each open chat's change says to the hand (`cues.ts`), as the store changes: the
 * chats the phone shows are looked at each time, their counts kept between looks.
 */
import type { SessionId } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'

import { countsOf, cuesOf, type Seen } from './cues.ts'
import { feel } from './haptics.ts'

export function watchCues(store: PageStore): void {
  const kept = new Map<SessionId, Seen>()
  const look = (): void => {
    const { open } = store.snapshot().view
    for (const [id, session] of Object.entries(open) as [SessionId, (typeof open)[SessionId]][]) {
      const { cues, seen } = cuesOf(kept.get(id), countsOf(session))
      kept.set(id, seen)
      for (const cue of cues) feel(cue)
    }
  }
  store.subscribe(look)
  look()
}

/**
 * Plays what each open chat's change says to the hand (`cues.ts`), as the store changes: the
 * chats the page shows are looked at each time, their counts kept between looks, and one that is
 * the same object as at the last look is passed by. A host with
 * haptics of its own starts it (the phone's app); a browser does not.
 */
import type { SessionId, SessionView } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import { countsOf, cuesOf, type Seen } from './cues.ts'
import { feelTouch } from './feel.ts'

export function watchCues(store: PageStore): () => void {
  const kept = new Map<SessionId, { readonly session: SessionView; readonly seen: Seen }>()
  const look = (): void => {
    const { open } = store.snapshot().view
    for (const [id, session] of Object.entries(open) as [SessionId, SessionView][]) {
      const last = kept.get(id)
      if (last?.session === session) continue
      const { cues, seen } = cuesOf(last?.seen, countsOf(session))
      kept.set(id, { session, seen })
      for (const cue of cues) feelTouch(cue)
    }
    for (const id of kept.keys()) {
      if (!Object.hasOwn(open, id)) kept.delete(id)
    }
  }
  const stop = store.subscribe(look)
  look()
  return stop
}

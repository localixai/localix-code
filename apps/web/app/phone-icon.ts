/**
 * The menu of the phone's app icon (a long press on it): it names the last chats of the machine
 * and project on the screen, and each of its rows opens the app by a link of the app's own, New
 * Session or a chat where it is, on another machine too. A link pressed before a machine's window
 * stands (the app was closed, or has none yet) waits for it.
 */
import type { PageStore } from '@localix-code/ui'
import { eventFired, followRecents, goAcross, routeNow, showNewSession } from '@localix-code/ui'

import { followAppLinks } from '../src/host/app-links.ts'
import type { AppOpens } from '../src/host/app-links.ts'
import type { Platform } from '../src/host/platform/port.ts'

export interface IconMenu {
  /** Names the last chats of `store` and opens its links there; the returned call stops. */
  readonly follow: (store: PageStore) => () => void
  /** No chats to name: the person signed out, or no machine is left. */
  readonly clear: () => void
}

const opensIn = (store: PageStore): Required<Pick<AppOpens, 'newSession' | 'window'>> => ({
  newSession: () => showNewSession(store),
  window: (at) => {
    const here = at.machine === routeNow().machine && at.project === routeNow().project
    goAcross(at)
    // The chat in front of what stands over it (a file, a terminal), as a notice's press does.
    // One that is gone has given way to a new chat already.
    if (here && at.chat !== null && routeNow().chat === at.chat) eventFired(`chat:${at.chat}:reply`)
  },
})

export function iconMenu({ recents, returns }: Pick<Platform, 'recents' | 'returns'>): IconMenu {
  let opens: ReturnType<typeof opensIn> | null = null
  let waiting: ((into: ReturnType<typeof opensIn>) => void) | null = null
  const open = (run: (into: ReturnType<typeof opensIn>) => void) => {
    if (opens === null) waiting = run
    else run(opens)
  }
  if (returns !== null)
    followAppLinks(returns, {
      newSession: () => open((into) => into.newSession()),
      window: (at) => open((into) => into.window(at)),
    })
  return {
    follow: (store) => {
      const mine = opensIn(store)
      opens = mine
      const run = waiting
      waiting = null
      run?.(mine)
      const stop = recents === null ? () => undefined : followRecents(store, recents)
      return () => {
        if (opens === mine) opens = null
        stop()
      }
    },
    clear: () => recents?.([]),
  }
}

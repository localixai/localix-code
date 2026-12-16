/**
 * What waits for the person, told to a host that says it outside the window (the system's
 * notices and the Dock's count on macOS): the Event Center's events that want the person
 * (`events.ts`), each with its words as a notice reads them, told again whenever that list
 * changes and only then. Read from the center's one list, so a notice never says what the center
 * does not.
 */
import type { PageStore } from '../page/store.ts'
import { eventsOf, LOOKS } from './events.ts'

/** One thing that waits, as a notice says it: its title, and its section and words under it. */
export interface WaitingNotice {
  readonly key: string
  readonly title: string
  readonly body: string
}

/** Tells `heard` what waits for the person now, and again at each change; returns the stop. */
export function followEvents(
  store: PageStore,
  heard: (now: readonly WaitingNotice[]) => void,
): () => void {
  let told: string | null = null
  const tell = () => {
    const { view } = store.snapshot()
    const now = eventsOf({
      sessions: view.sessions,
      terminals: view.terminals.list,
      account: view.account,
      asks: view.devices.asks,
      phase: view.connection.phase,
      keeper: null,
      update: null,
      outdated: view.connection.outdated ?? null,
    })
      .filter((event) => LOOKS[event.kind].urgent)
      .map((event) => ({
        key: event.key,
        title: event.title,
        body: `${LOOKS[event.kind].section} · ${event.detail}`,
      }))
    const keys = now.map((notice) => notice.key).join('\n')
    if (keys === told) return
    told = keys
    heard(now)
  }
  tell()
  return store.subscribe(tell)
}

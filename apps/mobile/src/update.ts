/**
 * The app's updates as the page holds them: the state the shell reads at start (which is also
 * when it looks for a newer manifest, at most every six hours), then each `update://state` it
 * tells. The actions answer at once and their progress comes by the same event. A server's
 * update is the servers' client's (`Local.update`), told by the server's own event.
 */
import type { Shell } from './local.ts'
import type { UpdateState } from './update-wire.ts'
import { UPDATE_EVENT, updateStateOf } from './update-wire.ts'

export interface Updates {
  readonly subscribe: (listener: () => void) => () => void
  /** Null until the shell first answers. */
  readonly snapshot: () => UpdateState | null
  readonly load: () => Promise<void>
  /** Looks for updates now. */
  readonly check: () => Promise<void>
  /** Downloads the app's update; Android's installer then asks the person. */
  readonly updateApp: () => Promise<void>
  readonly setAuto: (on: boolean) => Promise<void>
}

export function createUpdates(shell: Shell): Updates {
  let state: UpdateState | null = null
  const listeners = new Set<() => void>()
  const take = (value: unknown): void => {
    const next = updateStateOf(value)
    if (next === null) return
    state = next
    for (const listener of listeners) listener()
  }
  const ask = async (command: string, args?: Record<string, unknown>): Promise<void> =>
    take(await shell.invoke(command, args))
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => state,
    load: async () => {
      await shell.listen(UPDATE_EVENT, take)
      await ask('update_state')
    },
    check: () => ask('update_check'),
    updateApp: () => ask('update_app'),
    setAuto: (on) => ask('update_set_auto', { on }),
  }
}

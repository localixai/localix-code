/**
 * The app's own updates as the page holds them, by the same `update_*` commands on every system
 * (the phone plugin's on Android, the shell's own on macOS): the state the shell reads at the
 * start, when it also looks for a newer manifest (at most every six hours; again as the app comes
 * back to the front), then each `update://state` it tells. The actions answer at once; their
 * progress comes by the same event. A phone server's update is the servers' own
 * (`phone/servers.ts`), told by the server's event.
 */
import type { AppUpdates, AppUpdateState } from '@localix-code/ui'

import { UPDATE_EVENT, updateStateOf } from './app-update-wire.ts'

/** The shell's commands and events for updates; a fake in a test. */
export interface UpdatesShell {
  readonly invoke: (command: string, args?: Readonly<Record<string, unknown>>) => Promise<unknown>
  readonly listen: (event: string, heard: (payload: unknown) => void) => Promise<() => void>
}

export interface ShellUpdates extends AppUpdates {
  /** Hears the shell's changes, then reads where updates stand. */
  readonly load: () => Promise<void>
  /** Stops hearing the shell's update events. */
  readonly dispose: () => void
}

export function shellUpdates(shell: UpdatesShell): ShellUpdates {
  let state: AppUpdateState | null = null
  let unlisten: (() => void) | null = null
  let disposed = false
  const listeners = new Set<() => void>()
  const take = (value: unknown): void => {
    if (disposed) return
    const next = updateStateOf(value)
    if (next === null) return
    state = next
    for (const heard of listeners) heard()
  }
  const ask = async (command: string, args?: Readonly<Record<string, unknown>>): Promise<void> =>
    take(await shell.invoke(command, args))
  return {
    subscribe: (heard) => {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
    snapshot: () => state,
    load: async () => {
      const stop = await shell.listen(UPDATE_EVENT, take)
      if (disposed) {
        stop()
        return
      }
      unlisten?.()
      unlisten = stop
      await ask('update_state')
    },
    dispose: () => {
      disposed = true
      unlisten?.()
      unlisten = null
      listeners.clear()
    },
    check: () => ask('update_check'),
    updateApp: () => ask('update_app'),
    setAuto: (on) => ask('update_set_auto', { on }),
  }
}

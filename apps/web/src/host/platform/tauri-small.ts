/**
 * The small window as Localix Code's own window has it, over the shell's commands and events
 * (`src-tauri/src/platform/macos/small`): the person's switch, what is open
 * here, and the chat's way from one window into the other. The small window's own page is `tauri-spot.ts`. What the
 * shell tells is parsed here (S18); what cannot be read is said to the log and dropped.
 */
import { boolean, branded, fields, orNull, sessionId, string } from '@localix-code/contracts'
import type { Decoder } from '@localix-code/contracts'
import type { SmallWindowPort, SmallWindowThere, SmallWindowTold } from '@localix-code/ui'

import type { ShellCalls } from './port.ts'
import { hearUntil } from './tauri-hear.ts'

const there: Decoder<SmallWindowThere> = fields({ before: boolean })
const home = fields({ session: orNull(branded(sessionId)), cwd: string })

/** Each event of the shell's, read; null for one that cannot be. */
const TOLD: {
  readonly [K in SmallWindowTold['kind']]: (payload: unknown) => SmallWindowTold | null
} = {
  home: (payload) => {
    const read = home(payload)
    return read && { kind: 'home', session: read.session, folder: read.cwd }
  },
  folds: () => ({ kind: 'folds' }),
}

export function tauriSmallWindow(shell: ShellCalls, warn: (text: string) => void): SmallWindowPort {
  const failed = (what: string) => (error: unknown) => warn(`${what}: ${String(error)}`)
  /** Asks the shell for `command`, saying in the log what did not go. */
  const ask = (command: string, args?: Readonly<Record<string, unknown>>): void =>
    void shell.invoke(command, args).catch(failed(command))
  return {
    there: async () => {
      const said = await shell.invoke('small_there')
      const read = there(said)
      if (read === null && said !== null) warn('how the small window stands could not be read')
      return read
    },
    hear: (hearer) => {
      const stops = Object.entries(TOLD).map(([name, decode]) =>
        hearUntil<unknown>(
          (each) => shell.listen(`small://${name}`, each),
          (payload) => {
            const told = decode(payload)
            if (told === null) warn(`small://${name} could not be read`)
            else hearer(told)
          },
          failed(`small://${name}`),
        ),
      )
      return () => {
        for (const stop of stops) stop()
      }
    },
    on: (on) => ask('small_on', { on }),
    full: (on) => ask('small_full', { on }),
    open: () => ask('small_open'),
    from: (at) => ask('small_from', { at }),
    lands: (at) => ask('small_lands', { at }),
    now: (now) => ask('small_now', { now }),
  }
}

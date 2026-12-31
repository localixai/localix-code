/**
 * Localix Wing as Localix Code's own window has it, over the shell's commands and events
 * (`src-tauri/src/platform/macos/wing`): the person's switch, what the system lets the app do, what is open
 * here, and the chat's way from one window into the other. Wing's own page is `tauri-spot.ts`. What the
 * shell tells is parsed here (S18); what cannot be read is said to the log and dropped.
 */
import { boolean, branded, fields, orNull, sessionId, string } from '@localix-code/contracts'
import type { Decoder } from '@localix-code/contracts'
import type { SpotLeaves, WingPort, WingTold } from '@localix-code/ui'

import type { ShellCalls } from './port.ts'
import { hearUntil } from './tauri-hear.ts'

const there: Decoder<SpotLeaves> = fields({ reads: boolean, sees: boolean })
const heard = fields({ hears: boolean })
const home = fields({ session: orNull(branded(sessionId)), cwd: string })

/** Each event of the shell's, read; null for one that cannot be. */
const TOLD: { readonly [K in WingTold['kind']]: (payload: unknown) => WingTold | null } = {
  there: (payload) => {
    const read = there(payload)
    return read && { kind: 'there', there: read }
  },
  home: (payload) => {
    const read = home(payload)
    return read && { kind: 'home', session: read.session, folder: read.cwd }
  },
  folds: () => ({ kind: 'folds' }),
}

export function tauriWing(shell: ShellCalls, warn: (text: string) => void): WingPort {
  const failed = (what: string) => (error: unknown) => warn(`${what}: ${String(error)}`)
  /** Asks the shell for `command`, saying in the log what did not go. */
  const ask = (command: string, args?: Readonly<Record<string, unknown>>): void =>
    void shell.invoke(command, args).catch(failed(command))
  return {
    there: async () => {
      const said = await shell.invoke('wing_there')
      const read = there(said)
      if (read === null && said !== null) warn('how Localix Wing stands could not be read')
      return read
    },
    hear: (hearer) => {
      const stops = Object.entries(TOLD).map(([name, decode]) =>
        hearUntil<unknown>(
          (each) => shell.listen(`wing://${name}`, each),
          (payload) => {
            const told = decode(payload)
            if (told === null) warn(`wing://${name} could not be read`)
            else hearer(told)
          },
          failed(`wing://${name}`),
        ),
      )
      return () => {
        for (const stop of stops) stop()
      }
    },
    on: (on) => ask('wing_on', { on }),
    full: (on) => ask('wing_full', { on }),
    open: () => ask('wing_open'),
    from: (at) => ask('wing_from', { at }),
    lands: (at) => ask('wing_lands', { at }),
    look: () => ask('wing_look'),
    allow: (what) => ask('wing_allow', { what }),
    mayHear: async () => {
      const said = await shell
        .invoke('anywhere_tell', { what: 'hears', args: {} })
        .then((answer) => heard(answer) ?? 'it could not be read', String)
      if (typeof said !== 'string') return said.hears
      warn(`whether the microphone may be heard: ${said}`)
      return true
    },
    now: (now) => ask('wing_now', { now }),
  }
}

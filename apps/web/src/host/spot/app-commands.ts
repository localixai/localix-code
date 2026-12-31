/**
 * The commands an app takes in its own words, as a program gives them (`packages/hands`, `commands/`), over the shell's desk, which asks the
 * system: of no window, and with nothing the person has before them touched.
 */
import { boolean, fields, string } from '@localix-code/contracts'
import type { Commands } from '@localix-code/hands'
import { readWire } from '@localix-code/hands'

import type { SpotShell } from '../platform/tauri-spot.ts'

const worded = fields({ id: string, name: string, terms: (value: unknown) => value ?? null })

const running = fields({ runs: boolean })

export const appCommands = ({ tell }: Pick<SpotShell, 'tell'>): Commands => ({
  terms: async (app, asks) => {
    const read = worded(await tell('terms', { app, ...(asks === true ? { asks } : {}) }))
    if (read === null) throw new Error(`the words of ${app} could not be read`)
    return read
  },
  tell: async (command) => readWire(await tell('tell', { ...command })),
  runs: async (app) => running(await tell('runs', { app }))?.runs === true,
})

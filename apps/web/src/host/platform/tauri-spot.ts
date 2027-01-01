/**
 * Localix Wing's window over other apps as its own page has it, over the shell's commands and events
 * (`src-tauri/src/anywhere`): where the person is, what the app there shows and does, and a text put
 * in. What the shell tells is parsed here (S18), so nothing of another app reaches the ui in a shape
 * it does not know; what cannot be read is said to the log and dropped.
 */
import {
  array,
  boolean,
  fields,
  literal,
  number,
  oneOf,
  orNull,
  string,
  tagged,
} from '@localix-code/contracts'
import type { Decoder } from '@localix-code/contracts'
import type {
  Around,
  Look,
  MenuCommand,
  SpotNow,
  SpotPort,
  SpotPut,
  SpotShot,
  SpotTold,
} from '@localix-code/ui'
import { CANS, PARTS, SPOT_REFUSALS } from '@localix-code/ui'

import type { ShellCalls } from './port.ts'
import { hearUntil } from './tauri-hear.ts'

/** The small window's port, and any question of the desk's for the agent's hands (`app-page.ts`). */
export interface SpotShell extends SpotPort {
  readonly ask: (
    desk: number,
    what: string,
    args?: Readonly<Record<string, unknown>>,
  ) => Promise<unknown>
  /** A command to an app in its own words (`tell`), those words (`terms`), or whether it runs (`runs`): of no window. */
  readonly tell: (
    what: 'terms' | 'tell' | 'runs',
    args: Readonly<Record<string, unknown>>,
  ) => Promise<unknown>
  /** The commands of the one menu `path` leads to, the closed others left unread. */
  readonly command: (desk: number, path: readonly string[]) => Promise<readonly MenuCommand[]>
  /** The glass under the page is light or dark as the page is, or `follows` the system. */
  readonly look: (light: boolean, follows: boolean) => void
}

/** Said of a look that came late alone. */
const isSaid: Decoder<boolean> = (value) => value === true

const look: Decoder<Look> = fields({
  text: string,
  window: string,
  late: isSaid,
  spot: fields({
    app: fields({ id: string, name: string }),
    window: fields({ title: string, file: orNull(string), address: orNull(string) }),
    path: array(
      fields({
        part: oneOf(PARTS),
        name: string,
        value: orNull(string),
        can: array(oneOf(CANS)),
      }),
    ),
    chosen: fields({ text: string, editable: boolean, files: array(string), rows: number }),
    fields: number,
  }),
})

const now: Decoder<SpotNow> = fields({
  session: orNull(string),
  project: orNull(string),
  folder: string,
  harness: orNull(string),
  options: array(fields({ option: string, value: string })),
})

const opened = fields({ desk: number, from: orNull(number), asked: boolean, look, now })
const gone = fields({ desk: number, look })
const touched = fields({ desk: number })
const pointed = fields({ is: boolean })
const held = fields({ is: boolean })
const refused = fields({ why: oneOf(SPOT_REFUSALS) })
const around: Decoder<Around> = fields({ before: string, after: string, page: string })
const commands = fields({
  items: array<MenuCommand>(fields({ path: array(string), keys: string, on: boolean })),
})
const put: Decoder<SpotPut> = tagged<'kind', SpotPut>('kind', {
  done: fields({ kind: literal('done') }),
  nowhere: fields({ kind: literal('nowhere') }),
  copied: fields({ kind: literal('copied'), why: string }),
})
const kept = fields({ file: string, again: boolean })

/** Each event of the window, read into what its page is told; null for one that cannot be read. */
const TOLD: { readonly [K in SpotTold['kind']]: (payload: unknown) => SpotTold | null } = {
  opened: (payload) => {
    const read = opened(payload)
    return read && { kind: 'opened', ...read }
  },
  now: (payload) => {
    const read = now(payload)
    return read && { kind: 'now', now: read }
  },
  touched: (payload) => {
    const read = touched(payload)
    return read && { kind: 'touched', ...read }
  },
  pointed: (payload) => {
    const read = pointed(payload)
    return read && { kind: 'pointed', ...read }
  },
  held: (payload) => {
    const read = held(payload)
    return read && { kind: 'held', ...read }
  },
  refused: (payload) => {
    const read = refused(payload)
    return read && { kind: 'refused', ...read }
  },
  unopened: () => ({ kind: 'unopened' }),
  home: () => ({ kind: 'home' }),
  closed: () => ({ kind: 'closed' }),
}

/** How many characters round the place go to the agent: some three thousand tokens. */
const AROUND = 12_000

const two = (part: number): string => String(part).padStart(2, '0')

/** The person's day, as 2026-12-27. */
function today(): string {
  const at = new Date()
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
}

function parsed<T>(what: string, decode: Decoder<T>, answer: unknown): T {
  const value = decode(answer)
  if (value === null) throw new Error(`${what} could not be read`)
  return value
}

const isAddress = (from: string): boolean => /^https?:/.test(from)

/** Hears every event of the window, until the returned call. */
function hearAll(
  shell: ShellCalls,
  heard: (told: SpotTold) => void,
  log: {
    readonly warn: (text: string) => void
    readonly failed: (what: string) => (error: unknown) => void
  },
): () => void {
  const stops = Object.entries(TOLD).map(([name, decode]) =>
    hearUntil<unknown>(
      (each) => shell.listen(`anywhere://${name}`, each),
      (payload) => {
        const told = decode(payload)
        if (told === null) log.warn(`anywhere://${name} could not be read`)
        else heard(told)
      },
      log.failed(`anywhere://${name}`),
    ),
  )
  // What is open was told before this page was there to hear it.
  void shell.invoke('anywhere_hears').catch(log.failed('anywhere_hears'))
  return () => {
    for (const stop of stops) stop()
  }
}

export function tauriSpot(shell: ShellCalls, warn: (text: string) => void): SpotShell {
  const failed = (what: string) => (error: unknown) => warn(`${what}: ${String(error)}`)
  const tell = (command: string, args?: Readonly<Record<string, unknown>>): void =>
    void shell.invoke(command, args).catch(failed(command))
  const ask = (desk: number, what: string, args: Readonly<Record<string, unknown>> = {}) =>
    shell.invoke('anywhere_ask', { desk, what, args })
  const menu = async (desk: number, args?: Readonly<Record<string, unknown>>) =>
    parsed('commands', commands, await ask(desk, 'commands', args)).items
  return {
    ask,
    tell: (what, args) => shell.invoke('anywhere_tell', { what, args }),
    command: (desk, path) => menu(desk, { path }),
    look: (light, follows) => tell('anywhere_look', { light, follows }),
    hear: (heard) => hearAll(shell, heard, { warn, failed }),
    again: async (desk, any) => {
      const seen = await ask(desk, 'again', { any })
      return seen === null ? null : parsed('again', look, seen)
    },
    icon: async (desk) => parsed('icon', string, await ask(desk, 'icon')),
    around: async (desk) => parsed('around', around, await ask(desk, 'around', { most: AROUND })),
    commands: (desk) => menu(desk),
    choose: async (desk, path) => {
      await ask(desk, 'press-command', { path })
    },
    files: async (project) =>
      parsed('anywhere_files', array(string), await shell.invoke('anywhere_files', { project })),
    shot: async (desk): Promise<SpotShot> => {
      try {
        const data = parsed('the picture', string, await shell.invoke('anywhere_shot', { desk }))
        return { kind: 'shot', mime: 'image/jpeg', data }
      } catch (error) {
        if (error === 'sees') return { kind: 'sees' }
        failed('anywhere_shot')(error)
        return { kind: 'unseen' }
      }
    },
    put: async (desk, text, how) =>
      parsed('write_put', put, await shell.invoke('write_put', { desk, text, how })),
    size: (size) => tell('write_size', { ...size }),
    open: (from, asked) => tell('anywhere_open', { from, asked }),
    go: async (app, quiet) =>
      parsed('anywhere_go', gone, await shell.invoke('anywhere_go', { app, quiet })),
    where: async (desk) => parsed('where', look, await ask(desk, 'where')),
    drag: () => tell('anywhere_drag'),
    leave: (desk, stays) => tell('write_leave', { desk, stays }),
    release: (desk) => tell('anywhere_release', { desk }),
    silent: (desk) => tell('anywhere_silent', { desk }),
    bring: (desk) => tell('anywhere_bring', { desk }),
    home: (session, folder, front) => tell('anywhere_home', { session, cwd: folder, front }),
    allow: (what) => tell('write_allow', { what }),
    voices: () => tell('anywhere_voices'),
    keep: async (project, idea, from) => {
      const page = isAddress(from) ? from : ''
      const place = page === '' ? from : new URL(page).host
      const args = { project, idea: { ...idea, date: today(), place, page } }
      return parsed('anywhere_keep', kept, await shell.invoke('anywhere_keep', args))
    },
    unkeep: (file) => tell('anywhere_unkeep', { file }),
    warn,
  }
}

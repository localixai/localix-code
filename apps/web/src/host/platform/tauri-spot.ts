/**
 * The small window over other apps as its own page has it, over the shell's commands and events
 * (`src-tauri/src/anywhere`): which app it stands over, and the window itself. What the shell tells is parsed here
 * (S18), so nothing reaches the ui in a shape it does not know; what cannot be read is said to the log and dropped.
 */
import { array, boolean, fields, number, oneOf, orNull, string } from '@localix-code/contracts'
import type { Decoder } from '@localix-code/contracts'
import type { SpotApp, SpotNow, SpotPort, SpotTold } from '@localix-code/ui'
import { EDGES } from '@localix-code/ui'

import type { ShellCalls } from './port.ts'
import { hearUntil } from './tauri-hear.ts'

/** The small window's port, and what its page alone asks of the shell. */
export interface SpotShell extends SpotPort {
  /** The glass under the page is light or dark as the page is, or `follows` the system. */
  readonly look: (light: boolean, follows: boolean) => void
  /** Hears where the pointer is over the window while that has no keys (`tauri-hand.ts`), until the returned call; null, it is over none of it. */
  readonly points: (
    heard: (at: { readonly x: number; readonly y: number } | null) => void,
  ) => () => void
}

const app: Decoder<SpotApp> = fields({ id: string, name: string })

const now: Decoder<SpotNow> = fields({
  session: orNull(string),
  project: orNull(string),
  folder: string,
  harness: orNull(string),
  options: array(fields({ option: string, value: string })),
})

const opened = fields({ opening: number, from: orNull(string), asked: boolean, app, now })
const touched = fields({ opening: number })
const edge = fields({ edge: oneOf(EDGES) })
const points = fields({ at: orNull(fields({ x: number, y: number })) })
const held = fields({ is: boolean })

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
  edge: (payload) => {
    const read = edge(payload)
    return read && { kind: 'edge', ...read }
  },
  held: (payload) => {
    const read = held(payload)
    return read && { kind: 'held', ...read }
  },
  unopened: () => ({ kind: 'unopened' }),
  home: () => ({ kind: 'home' }),
  closed: () => ({ kind: 'closed' }),
}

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
  return {
    look: (light, follows) => tell('anywhere_look', { light, follows }),
    hear: (heard) => hearAll(shell, heard, { warn, failed }),
    points: (heard) =>
      hearUntil<unknown>(
        (each) => shell.listen('anywhere://points', each),
        (payload) => {
          const told = points(payload)
          if (told === null) warn('anywhere://points could not be read')
          else heard(told.at)
        },
        failed('anywhere://points'),
      ),
    icon: async (of) => {
      const address = string(await shell.invoke('anywhere_icon', { app: of }))
      if (address === null) throw new Error('the picture could not be read')
      return address
    },
    size: (size) => tell('anywhere_size', { ...size }),
    open: (from, asked) => tell('anywhere_open', { from, asked }),
    bring: (of, from) => tell('anywhere_bring', { app: of, from }),
    parts: (drawn) => tell('anywhere_parts', { drawn }),
    drag: () => tell('anywhere_drag'),
    leave: (opening, how) => tell('anywhere_leave', { opening, how }),
    home: (session, folder, front) => tell('anywhere_home', { session, cwd: folder, front }),
    allow: () => tell('microphone_settings'),
    voices: () => tell('anywhere_voices'),
    warn,
  }
}

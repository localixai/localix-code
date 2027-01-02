/**
 * The small window over other apps as its own page has it, over the shell's commands and events
 * (`src-tauri/src/spot`): the window itself. What the shell tells is parsed here
 * (S18), so nothing reaches the ui in a shape it does not know; what cannot be read is said to the log and dropped.
 */
import { array, boolean, fields, number, oneOf, orNull, string } from '@localix-code/contracts'
import type { Decoder } from '@localix-code/contracts'
import type { SpotNow, SpotPort, SpotTold } from '@localix-code/ui'
import { SHELF_PLACES } from '@localix-code/ui'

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

const now: Decoder<SpotNow> = fields({
  session: orNull(string),
  project: orNull(string),
  folder: string,
  harness: orNull(string),
  options: array(fields({ option: string, value: string })),
})

const opened = fields({
  opening: number,
  by: oneOf(['called', 'pointed', 'along'] as const),
  now,
})
const place = fields({
  deep: number,
  long: number,
  middle: number,
  dock: number,
  notch: orNull(fields({ deep: number, long: number })),
})
const touched = fields({ opening: number })
const edge = fields({ edge: oneOf(SHELF_PLACES) })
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
  place: (payload) => {
    const read = place(payload)
    return read && { kind: 'place', place: read }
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
      (each) => shell.listen(`spot://${name}`, each),
      (payload) => {
        const told = decode(payload)
        if (told === null) log.warn(`spot://${name} could not be read`)
        else heard(told)
      },
      log.failed(`spot://${name}`),
    ),
  )
  // What is open was told before this page was there to hear it.
  void shell.invoke('spot_hears').catch(log.failed('spot_hears'))
  return () => {
    for (const stop of stops) stop()
  }
}

export function tauriSpot(shell: ShellCalls, warn: (text: string) => void): SpotShell {
  const failed = (what: string) => (error: unknown) => warn(`${what}: ${String(error)}`)
  const tell = (command: string, args?: Readonly<Record<string, unknown>>): void =>
    void shell.invoke(command, args).catch(failed(command))
  return {
    look: (light, follows) => tell('spot_look', { light, follows }),
    hear: (heard) => hearAll(shell, heard, { warn, failed }),
    points: (heard) =>
      hearUntil<unknown>(
        (each) => shell.listen('spot://points', each),
        (payload) => {
          const told = points(payload)
          if (told === null) warn('spot://points could not be read')
          else heard(told.at)
        },
        failed('spot://points'),
      ),
    stands: (drawn) => tell('spot_stands', { drawn }),
    open: (how) => tell('spot_open', { how }),
    parts: (drawn) => tell('spot_parts', { drawn }),
    leave: (opening, how) => tell('spot_leave', { opening, how }),
    home: (session, folder, front) => tell('spot_home', { session, cwd: folder, front }),
    voices: () => tell('spot_voices'),
    warn,
  }
}

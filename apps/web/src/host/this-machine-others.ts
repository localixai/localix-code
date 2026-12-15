/**
 * The account's other machines as the app's own localixd (`this-machine`, This Mac's now) lists them (`_ai.localix/machines/list`,
 * read with the account's token by the daemon; reached through its socket at
 * `/acp?machine=<device>`, end to end encrypted). The list is asked each time a window on This
 * Mac links, never on a timer, and kept in the app's storage, so a window opened on another
 * machine (which may not list them) shows the same list; a machine signed out or refused keeps
 * none. Every window shares one live list: an answer in one reaches the menus of all.
 */
import { isDevice } from './account-machines.ts'
import type { Listed } from './machine-list.ts'
import { entryOf } from './machine-list.ts'

/** Where the last list is kept. */
export const KEPT = 'localix.mac.machines'

/** One machine of the account, as the list's entry shows it. */
interface Other {
  readonly device: string
  readonly name: string
  readonly version: string
  /** When its link came, ms since the epoch; NaN when the daemon did not say. */
  readonly since: number
}

/** The machines of an answer or a kept list; none for what is not one. */
export function othersOf(value: unknown): readonly Other[] {
  const machines = (value as { machines?: unknown } | null)?.machines
  if (!Array.isArray(machines)) return []
  return machines.flatMap((one: unknown) => {
    const m = (one ?? {}) as Record<string, unknown>
    const { device, name, version, since } = m
    if (typeof device !== 'string' || !isDevice(device) || typeof name !== 'string') return []
    return [
      {
        device,
        name,
        version: typeof version === 'string' ? version : '',
        since: typeof since === 'string' ? Date.parse(since) : Number.NaN,
      },
    ]
  })
}

/** An account's machine as a machine of the list: reached through this Mac's localixd. */
export const otherEntry = (other: Other): Listed =>
  entryOf({ ...other, seen: other.since }, 'through this Mac')

/** The list kept by the last answer. */
export function keptOthers(storage: Storage): readonly Other[] {
  try {
    return othersOf(JSON.parse(storage.getItem(KEPT) ?? 'null') as unknown)
  } catch {
    return []
  }
}

/** Keeps an answer (or none, for a machine that listed none or was refused); whether it changed. */
export function keepOthers(storage: Storage, answer: unknown): boolean {
  const text = JSON.stringify({ machines: othersOf(answer).map((o) => ({ ...o, since: iso(o) })) })
  if (storage.getItem(KEPT) === text) return false
  storage.setItem(KEPT, text)
  return true
}

const iso = (other: Other): string | null =>
  Number.isNaN(other.since) ? null : new Date(other.since).toISOString()

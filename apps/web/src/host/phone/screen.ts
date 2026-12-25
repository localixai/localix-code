/**
 * Which screen the phone's app stands on (TERM-182), from what there is and what the person asked
 * for: the start, while there is no computer at all, another server is asked for, or one begun is not
 * at its chat yet; a server's repair, watched; else the window. Pure and read anew each time, so a
 * start the app was closed in the middle of is found where it was, and a server that is removed or a
 * computer that joins leads somewhere true.
 */
import type { PhoneServer } from '@localix-code/contracts'

import type { Start } from './start.ts'

/** What the person asked for last. */
export interface Asked {
  /** The start under way; null for none. */
  readonly start: Start | null
  /** The server whose repair is on the screen. */
  readonly repairing: string | null
}

/** What is asked as the app opens: the start it was closed in the middle of, or a setup that has no
 *  word of its own kept (one begun by an earlier app). */
export function askedFirst(servers: readonly PhoneServer[], kept: Start | null): Asked {
  const known = servers.find((each) => each.id === kept?.server)
  const start = kept !== null && known !== undefined ? kept : null
  const begun = servers.find((each) => !each.installed)
  return {
    start: start ?? (begun === undefined ? null : { server: begun.id, agent: null }),
    repairing: null,
  }
}

export type Screen =
  | { readonly at: 'start'; readonly server: PhoneServer | null; readonly first: boolean }
  | { readonly at: 'repair'; readonly server: PhoneServer }
  | { readonly at: 'window' }

/** `computers`: how many the person's account has. */
export function screenOf(servers: readonly PhoneServer[], computers: number, asked: Asked): Screen {
  const { start } = asked
  const alone = computers === 0 && !servers.some((each) => each.installed)
  const mended = servers.find((each) => each.id === asked.repairing)
  if (mended !== undefined) return { at: 'repair', server: mended }
  const server = servers.find((each) => each.id === start?.server) ?? null
  // One whose server is gone has nothing to go on with, unless none was made for it yet.
  const goes = start !== null && (start.server === null || server !== null)
  if (goes || alone)
    return { at: 'start', server: server ?? (alone ? (servers[0] ?? null) : null), first: alone }
  return { at: 'window' }
}

/**
 * A server of this phone in a few words: where it stands, how large a thing is, why the phone
 * refused an act, and the change a person feels in the hand when its setup ends. Pure: the screens
 * read these.
 */
import type { PhonePhase, PhoneServer } from '@localix-code/contracts'

/** Why the phone refused an act, in its own words. */
export const whyOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Megabytes, as a person reads a size. */
export const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`

const WORDS: { readonly [P in PhonePhase]: string } = {
  stopped: 'Stopped',
  installing: 'Starting…',
  starting: 'Starting…',
  running: 'Running',
  stopping: 'Stopping…',
  failed: 'Stopped',
}

/** Where the server stands, in a word or two. */
export const statusOf = (server: PhoneServer): string => WORDS[server.phase]

/** Whether the server is on its way: a person's act on it waits. */
export const BUSY: { readonly [P in PhonePhase]: boolean } = {
  stopped: false,
  installing: true,
  starting: true,
  running: false,
  stopping: true,
  failed: false,
}

/** What a person feels as a server's phase moves: one that came to run, or failed to. */
export function cueOf(
  before: PhonePhase | undefined,
  after: PhonePhase,
): 'done' | 'stopped' | null {
  if (before === undefined || !BUSY[before]) return null
  if (after === 'running') return 'done'
  return after === 'failed' ? 'stopped' : null
}

/**
 * How this device plays a file of a computer without having it whole (TERM-174): the host gives a
 * way that turns a file read as it goes into an address its own player opens, asks from any place and
 * seeks in. The player says how it stands, so that no more is read than it needs. Absent (a page
 * without a service worker), a film is read whole first.
 */
import type { FileHeard, FileReading, FileSpan, Stamp } from '@localix-code/contracts'

/** How the player of a file stands, in seconds of it. */
export interface Playing {
  readonly at: number
  /** How long the file is; 0 while that is not known. */
  readonly of: number
  /** How far on it says it has the file without a gap. */
  readonly ahead: number
  /** It has not enough to go on. */
  readonly waits: boolean
  /** The person pressed Play once. */
  readonly played: boolean
  /** It is on its way to another place. */
  readonly seeks: boolean
}

/** An address a player opens, until `stop`. */
export interface Stream {
  readonly url: string
  /** The file as it was opened. */
  readonly stamp: Stamp
  readonly told: (now: Playing) => void
  /** Whether the player was given any of it: one that fails with none was refused, not displeased. */
  readonly given: () => boolean
  readonly stop: () => void
}

/** Opens the file `read` reads, of `type`; `changed` runs once it is found to be another now. Null
 *  where this page has no way after all. */
export type OpenStream = (
  read: (span: FileSpan, heard: FileHeard) => FileReading,
  type: string,
  changed: () => void,
) => Promise<Stream | null>

let open: OpenStream | null = null

export const setMediaStream = (way: OpenStream | null): void => {
  open = way
}

export const mediaStream = (): OpenStream | null => open

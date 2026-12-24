/**
 * How this device plays a file that is elsewhere without having it whole (TERM-174): the host gives
 * a way that turns a file read by parts into an address its own player opens, asks from any place
 * and seeks in. Absent (a browser, the Mac), a film is read whole first.
 */

/** A part of a file, with the whole file's size and the time it last changed. */
export interface Slice {
  readonly data: Uint8Array
  readonly size: number
  readonly modified: number
}

/** Reads up to `length` bytes from `offset`; rejects with why it could not. */
export type ReadSlice = (offset: number, length: number) => Promise<Slice>

/** An address a player opens, until `stop`. */
export interface Stream {
  readonly url: string
  readonly stop: () => void
}

type OpenStream = (read: ReadSlice, type: string, size: number) => Promise<Stream>

let open: OpenStream | null = null

export const setMediaStream = (way: OpenStream | null): void => {
  open = way
}

export const mediaStream = (): OpenStream | null => open

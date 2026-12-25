/**
 * A file of the computer read as it goes (TERM-174): any part of it, coming as fast as what came is
 * taken. The runtime gives such reads (a byte stream of the connection, or slices where it has
 * none), the ui's file port names them, and the page's film asks them.
 */

/** A file's size and when it last changed (ms since the epoch), as it was read: the same two later
 *  mean the same file, so it need not be read again to know. */
export interface Stamp {
  readonly size: number
  readonly modified: number
}

/** The bytes asked for. */
export interface FileSpan {
  readonly from: number
  /** Up to but not with this one; to the file's end when left out. */
  readonly to?: number
  /** At most so many before any is taken, where even the first ones are in somebody's way. */
  readonly first?: number
}

/** Why nothing more comes of a read, each told apart by the one field it has. */
export type ReadEnd =
  /** All that was asked for came. */
  | { readonly whole: true }
  /** Cut on the way (the connection went, the computer let go of a file nobody read on): what is
   *  still wanted is asked for again. */
  | { readonly cut: true }
  /** The file is another than when the read began. */
  | { readonly changed: true }
  /** It cannot be read: why, in a sentence for the person. */
  | { readonly note: string }

/** What a read tells: the file as it was opened, then its bytes in order, then why it ended, once. */
export interface FileHeard {
  readonly opened: (stamp: Stamp) => void
  readonly bytes: (bytes: Uint8Array) => void
  readonly ended: (end: ReadEnd) => void
}

/** A read under way. */
export interface FileReading {
  /** Every byte before `upTo` was taken: as many more may come as the link carries at once. */
  readonly took: (upTo: number) => void
  /** How many bytes the link carries at once now: what is nearer than this to what comes is here
   *  sooner by waiting than by a read of its own. */
  readonly reach: () => number
  /** Ends it at once: nothing more of it is asked for, or told. */
  readonly close: () => void
}

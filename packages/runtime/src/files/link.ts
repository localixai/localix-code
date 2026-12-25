/**
 * One connection to the computer as files are read over it (TERM-174): the pace every read of it
 * shares, its byte streams where it has them, and what was learned of the computer behind it. The
 * host gives the streams (`StreamSource`: the relay's transport, whose channels carry them); a
 * connection without them (the app's own socket) carries slices alone.
 */
import type { Pace } from './pace.ts'
import { FIRST } from './pace.ts'

/** What a byte stream of a connection tells (`transport-relay`'s `StreamHeard`). */
export interface StreamHeard {
  readonly accepted: (answer: Uint8Array) => void
  readonly bytes: (bytes: Uint8Array) => void
  readonly done: () => void
  readonly closed: (code: number, reason: string) => void
}

/** One connection's byte streams to the computer's services (localixd `docs/channels.md`). */
export interface StreamLink {
  readonly open: (
    service: string,
    params: object,
    heard: StreamHeard,
  ) => {
    readonly send: (bytes: Uint8Array) => void
    readonly end: () => void
    readonly grant: (bytes: number) => void
    readonly close: () => void
  }
  /** Resolves once the computer answered something it answers at once. */
  readonly ping: () => Promise<void>
  /** Lets the computer send so many bytes more of its answers at once; below zero, fewer again. */
  readonly widen: (bytes: number) => void
}

/** The connections with byte streams a host makes to one computer. */
export interface StreamSource {
  /** Runs `then` with a connection that stands, now or once one does; returns how to wait no more. */
  readonly standing: (then: (link: StreamLink) => void) => () => void
}

/** What the computer's answers are let ahead by is changed by steps of this at least, and is so much
 *  more than the slices take: a channel's bytes are let on again a quarter of its credit at a time. */
const STEP = 64 * 1024

export class FileLink {
  /** The computer behind it serves no `files`: an older localixd, asked once. */
  filesless = false
  /** How many reads by slices are under way, and how much further the computer's answers, which
   *  carry the slices, are let ahead for them. */
  private slices = 0
  private wider = 0

  constructor(
    readonly streams: StreamLink | null,
    readonly pace: Pace,
  ) {}

  /** A read by slices began, or ended. */
  slicing(change: 1 | -1): void {
    this.slices += change
    this.fit()
  }

  /** Lets the computer's answers as far ahead as the pace says while a read by slices is under way,
   *  and as far as every channel's bytes go once there is none: a wide window is a long queue for
   *  what else is answered. */
  fit(): void {
    const wider = this.slices === 0 ? 0 : Math.max(0, this.pace.width + STEP - FIRST)
    if (wider > 0 && Math.abs(wider - this.wider) < STEP) return
    if (wider === this.wider) return
    this.streams?.widen(wider - this.wider)
    this.wider = wider
  }
}

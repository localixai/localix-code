/**
 * What a connection says of bytes that move with no whole message to show for it: a part of a long
 * one that came, room the machine made as it took what goes. Whoever asks whether the connection is
 * alive waits for it then (`Target.moved`). Said as `busy` changes, and otherwise now and then.
 */

/** So much waiting to go keeps an answer behind it. */
const BUSY_BYTES = 64 * 1024
/** How often bytes that come are said, ms. */
const SAID_EVERY_MS = 500

export interface Moved {
  /** The machine sent something. */
  readonly came: boolean
  /** Much of what this side said still waits to go. */
  readonly busy: boolean
}

/** What was said and waits: for the machine to make room, or for the network to take it. */
export const leftOf = (channel: { left(): number }, socket: Pick<WebSocket, 'bufferedAmount'>) =>
  channel.left() + socket.bufferedAmount

export class Moving {
  private busy = false
  private said = -SAID_EVERY_MS

  constructor(
    private readonly tell: (moved: Moved) => void,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** `left` bytes wait to go. */
  goes(left: number): void {
    const busy = left > BUSY_BYTES
    if (busy === this.busy) return
    this.busy = busy
    this.tell({ came: false, busy })
  }

  /** A record came, `whole` when it ended a message, with `left` bytes waiting to go. */
  came(whole: boolean, left: number): void {
    const busy = left > BUSY_BYTES
    const at = this.now()
    if (busy === this.busy && (whole || at - this.said < SAID_EVERY_MS)) return
    this.busy = busy
    this.said = at
    this.tell({ came: true, busy })
  }
}

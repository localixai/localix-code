/**
 * The `messages` discipline (localixd `docs/channels.md`, "Disciplines"): a channel's bytes as
 * messages, each `length (u32) || flags (u8) || body`, `length` counting the flags and the body;
 * bit 0 of `flags` says the body is deflate-raw, chosen for bodies of 1 KiB or more when that is
 * smaller. A message is at most 32 MiB before compression.
 */
import type { Crypto } from '../crypto/port.ts'
import { joined } from '../protocol/bytes.ts'

const MESSAGE_MOST = 32 * 1024 * 1024
const DEFLATE_FROM = 1024
const DEFLATED = 1

/** A channel's messages cannot be read: the channel is reset. */
class MessageError extends Error {}

/** `body` as one message of a channel's bytes; deflated when `deflate` and smaller so. */
export async function writeMessage(
  crypto: Crypto,
  body: Uint8Array,
  deflate: boolean,
): Promise<Uint8Array> {
  if (body.length > MESSAGE_MOST) throw new MessageError('a message past 32 MiB')
  let flags = 0
  let carried = body
  if (deflate && body.length >= DEFLATE_FROM) {
    const packed = await crypto.deflateRaw(body)
    if (packed.length < body.length) {
      flags = DEFLATED
      carried = packed
    }
  }
  const out = new Uint8Array(5 + carried.length)
  new DataView(out.buffer).setUint32(0, carried.length + 1)
  out[4] = flags
  out.set(carried, 5)
  return out
}

/** Where the message `bytes` start with ends; null before the four bytes of its length are there. */
function endOf(bytes: Uint8Array): number | null {
  if (bytes.length < 4) return null
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0)
  if (length === 0) throw new MessageError('a message with no flags')
  if (length > MESSAGE_MOST + 1) throw new MessageError('a message past 32 MiB')
  return 4 + length
}

/**
 * The whole messages of a channel's bytes as they come, in order. What makes no whole message yet
 * is held as the pieces it came in and joined once, when the message is whole: a message of many
 * frames is not copied again for each. A take that throws leaves what was held before it.
 */
export class MessageReader {
  /** The start of a message not whole yet; no piece is empty. */
  private pieces: Uint8Array[] = []
  private size = 0

  constructor(private readonly crypto: Crypto) {}

  /** Takes `bytes`, the reader's to keep, and gives the bodies of the messages they complete. */
  async take(bytes: Uint8Array): Promise<Uint8Array[]> {
    const size = this.size + bytes.length
    const first = this.firstEnd(bytes)
    if (first === null || size < first) {
      if (bytes.length > 0) this.pieces.push(bytes)
      this.size = size
      return []
    }
    const whole = joined([...this.pieces, bytes])
    const bodies: Uint8Array[] = []
    let at = 0
    for (;;) {
      const rest = whole.subarray(at)
      const end = endOf(rest)
      if (end === null || rest.length < end) break
      const flags = rest[4]
      const body = rest.slice(5, end)
      if (flags === 0) bodies.push(body)
      else if (flags === DEFLATED) bodies.push(await this.crypto.inflateRaw(body, MESSAGE_MOST))
      else throw new MessageError('a message with an unknown flag')
      at += end
    }
    const left = whole.slice(at)
    this.pieces = left.length > 0 ? [left] : []
    this.size = left.length
    return bodies
  }

  /** `endOf` what is held with `bytes` after it, read from its first four bytes alone. */
  private firstEnd(bytes: Uint8Array): number | null {
    const heads = [...this.pieces.slice(0, 4), bytes].map((piece) => piece.subarray(0, 4))
    return endOf(joined(heads))
  }
}

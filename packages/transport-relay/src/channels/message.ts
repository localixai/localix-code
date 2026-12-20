/**
 * The `messages` discipline (localixd `docs/channels.md`, "Disciplines"): a channel's bytes as
 * messages, each `length (u32) || flags (u8) || body`, `length` counting the flags and the body;
 * bit 0 of `flags` says the body is deflate-raw, chosen for bodies of 1 KiB or more when that is
 * smaller. A message is at most 32 MiB before compression.
 */
import type { Crypto } from '../crypto/port.ts'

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

/** The whole messages of a channel's bytes as they come, in order. */
export class MessageReader {
  private held = new Uint8Array(0)

  constructor(private readonly crypto: Crypto) {}

  /** Takes `bytes` and gives the bodies of the messages they complete. */
  async take(bytes: Uint8Array): Promise<Uint8Array[]> {
    const joined = new Uint8Array(this.held.length + bytes.length)
    joined.set(this.held)
    joined.set(bytes, this.held.length)
    const bodies: Uint8Array[] = []
    let at = 0
    for (;;) {
      const rest = joined.subarray(at)
      if (rest.length < 4) break
      const length = new DataView(rest.buffer, rest.byteOffset).getUint32(0)
      if (length === 0) throw new MessageError('a message with no flags')
      if (length > MESSAGE_MOST + 1) throw new MessageError('a message past 32 MiB')
      if (rest.length < 4 + length) break
      const flags = rest[4]
      const body = rest.slice(5, 4 + length)
      if (flags === 0) bodies.push(body)
      else if (flags === DEFLATED) bodies.push(await this.crypto.inflateRaw(body, MESSAGE_MOST))
      else throw new MessageError('a message with an unknown flag')
      at += 4 + length
    }
    this.held = joined.slice(at)
    return bodies
  }
}

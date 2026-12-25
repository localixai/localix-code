/**
 * One stream after its handshake (localixd `docs/channels.md`): records sealed under the
 * handshake's ciphers, each carrying frames of the stream's channels; the page's `acp` channel
 * (`channels/dialled.ts`) carries one message per ACP message, in the order sent and received. A
 * frame that does not open, or a record the channels refuse, ends the stream (`4400`): there is no
 * resynchronisation. The end is told once, with the socket's close code.
 */
import type { Dialled } from '../channels/dialled.ts'
import { linesOf } from '../channels/dialled.ts'
import type { Crypto } from '../crypto/port.ts'
import { Opener, RECORD_OPTIONS, Sealer } from '../noise/frames.ts'
import type { Finished } from '../noise/ik.ts'
import { plain, utf8 } from '../protocol/bytes.ts'
import type { Frames } from './relay.ts'

/** The close a stream gets when a frame does not open or breaks the channels' protocol. */
export const E2E_FAILED = 4400

interface Heard {
  readonly message: (text: string) => void
  /** The stream ended: the close code and its reason, once. */
  readonly ended: (code: number, reason: string) => void
}

export interface SealedStream {
  readonly send: (text: string) => void
  readonly close: () => void
}

/** A served stream's parts: its frames, the ciphers its handshake `finished` with, `dialled` the
 *  page's `acp` channel, and `first`, a record made before the stream was served (a pairing's,
 *  which opens the channel), which goes out before anything else. */
interface Served {
  readonly frames: Frames
  readonly finished: Pick<Finished, 'send' | 'receive'>
  readonly dialled: Dialled
  readonly first?: Uint8Array
}

/** Serves a stream: records both ways under its ciphers, the `acp` channel's messages to `heard`. */
export function sealedStream(crypto: Crypto, served: Served, heard: Heard): SealedStream {
  const { frames, finished, dialled, first = null } = served
  const sealer = new Sealer(crypto, finished.send, RECORD_OPTIONS)
  const opener = new Opener(crypto, finished.receive, RECORD_OPTIONS)
  const broken = (): void => frames.socket.close(E2E_FAILED, 'e2e_failed')
  const out = async (record: Uint8Array): Promise<void> =>
    frames.socket.send(plain(await sealer.seal(record)))
  // Sends and the records they make go out in order; reading may queue records of its own (credit).
  let sending: Promise<void> = first === null ? Promise.resolve() : out(first).catch(broken)
  const flush = (): void => {
    sending = sending
      .then(async () => {
        for (let record = dialled.nextRecord(); record !== null; record = dialled.nextRecord())
          await out(record)
      })
      .catch(broken)
  }
  const pump = async (): Promise<readonly [number, string]> => {
    for (let frame = await frames.next(); frame !== null; frame = await frames.next()) {
      let messages: string[]
      try {
        if (typeof frame === 'string') throw new Error('a text frame on a stream')
        messages = linesOf(await dialled.receive(await opener.open(frame)))
      } catch {
        broken()
        return [E2E_FAILED, 'e2e_failed']
      }
      flush()
      for (const message of messages) heard.message(message)
    }
    return [frames.closed() ?? 0, frames.reason()]
  }
  void pump().then((end) => heard.ended(...end))
  return {
    send: (text) => {
      // A message that cannot be sent (past a message's bound) ends the stream, as a frame that
      // does not open does: the ones after it would arrive out of order.
      sending = sending.then(() => dialled.send(utf8(text))).catch(broken)
      flush()
    },
    close: () => frames.socket.close(1000),
  }
}

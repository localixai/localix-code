/**
 * One stream after its handshake (localixd `docs/link.md`, "Sealed frames"): each message sealed
 * into one binary frame, in the order sent; each frame opened into one message, in the order it
 * came. A frame that does not open ends the stream (`4400 e2e_failed`): there is no
 * resynchronisation. The end is told once, with the socket's close code.
 */
import type { Crypto } from '../crypto/port.ts'
import { Opener, Sealer } from '../noise/frames.ts'
import type { Finished } from '../noise/ik.ts'
import { utf8 } from '../protocol/bytes.ts'
import type { Frames } from './relay.ts'

/** The close a stream gets when a frame does not open. */
export const E2E_FAILED = 4400

const UTF8 = new TextDecoder('utf-8', { fatal: true })

export interface Heard {
  readonly message: (text: string) => void
  /** The stream ended: the close code, once. */
  readonly ended: (code: number) => void
}

export interface SealedStream {
  readonly send: (text: string) => void
  readonly close: () => void
}

/** Serves `frames` under the ciphers `finished` split, telling `heard` what opens. */
export function sealedStream(
  crypto: Crypto,
  frames: Frames,
  finished: Finished,
  heard: Heard,
): SealedStream {
  const sealer = new Sealer(crypto, finished.send)
  const opener = new Opener(crypto, finished.receive)
  let sending: Promise<unknown> = Promise.resolve()
  void (async () => {
    for (let frame = await frames.next(); frame !== null; frame = await frames.next()) {
      let decoded: string
      try {
        if (typeof frame === 'string') throw new Error('a text frame on a stream')
        decoded = UTF8.decode(await opener.open(frame))
      } catch {
        frames.socket.close(E2E_FAILED, 'e2e_failed')
        return heard.ended(E2E_FAILED)
      }
      heard.message(decoded)
    }
    heard.ended(frames.closed() ?? 0)
  })()
  return {
    send: (text) => {
      sending = sending
        .then(async () => frames.socket.send((await sealer.seal(utf8(text))).slice()))
        // A message that cannot be sealed (past a frame's bound) ends the stream, as a frame
        // that does not open does: the ones after it would arrive out of order.
        .catch(() => frames.socket.close(E2E_FAILED, 'e2e_failed'))
    },
    close: () => frames.socket.close(1000),
  }
}

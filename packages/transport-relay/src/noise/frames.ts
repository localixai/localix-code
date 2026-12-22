/**
 * Sealed frames, one record of the stream's channels each (localixd `docs/link.md`, "Sealed
 * frames"): `flags || body` sealed by the direction's cipher. Bit 0 of `flags` says the body is
 * deflate-raw; any other bit set is refused. Where the options allow it (the recorded vectors do,
 * `RECORD_OPTIONS` does not), a body of 1 KiB or more is deflated when that is smaller. A
 * frame that fails to open ends its direction: the first failure is kept and every later call
 * is refused with it, with no resynchronisation. Each direction rekeys every 2^20 messages.
 */
import type { Crypto } from '../crypto/port.ts'
import { CryptoError } from '../crypto/port.ts'
import { concat } from '../protocol/bytes.ts'
import type { CipherState } from './cipher.ts'

const FLAG_DEFLATE = 1
const COMPRESS_FROM = 1024
const TAG_BYTES = 16
/** The most a body may be, so its frame fits the 32 MiB a stream carries. */
const MAX_BODY_BYTES = 32 * 1024 * 1024 - 1 - TAG_BYTES
const REKEY_EVERY = 2n ** 20n

/** Why a direction ended: a frame that did not open or decode. */
export type FrameFault = 'malformed' | 'inflate' | 'too_large' | 'decrypt' | 'bad_key'

export class FrameError extends Error {
  constructor(
    readonly fault: FrameFault,
    detail: string,
  ) {
    super(`${fault}: ${detail}`)
  }
}

export interface FrameOptions {
  readonly maxBodyBytes: number
  readonly rekeyEvery: bigint
  /** Whether a body of 1 KiB or more is deflated when that is smaller. */
  readonly deflate: boolean
}

export const DEFAULT_OPTIONS: FrameOptions = {
  maxBodyBytes: MAX_BODY_BYTES,
  rekeyEvery: REKEY_EVERY,
  deflate: true,
}

/** A stream of channels' records (localixd `docs/channels.md`, "Records"): bodies of at most 65 519
 *  bytes, never deflated here, since a `messages` channel deflates its own bodies. */
export const RECORD_OPTIONS: FrameOptions = {
  maxBodyBytes: 65_536 - 1 - TAG_BYTES,
  rekeyEvery: REKEY_EVERY,
  deflate: false,
}

/** `flags || body`: deflated when allowed, the body is at least 1 KiB and that comes out smaller. */
async function encodeBody(crypto: Crypto, body: Uint8Array, deflate: boolean): Promise<Uint8Array> {
  if (deflate && body.length >= COMPRESS_FROM) {
    const deflated = await crypto.deflateRaw(body)
    if (deflated.length + 1 <= body.length) return concat(Uint8Array.of(FLAG_DEFLATE), deflated)
  }
  return concat(Uint8Array.of(0), body)
}

/** The body of `flags || …`, at most `limit` bytes once inflated. */
async function decodeBody(
  crypto: Crypto,
  plaintext: Uint8Array,
  limit: number,
): Promise<Uint8Array> {
  const flags = plaintext[0]
  if (flags === undefined) throw new FrameError('malformed', 'a message has no flags')
  if ((flags & ~FLAG_DEFLATE) !== 0)
    throw new FrameError('malformed', 'a message has unknown flags')
  const rest = plaintext.subarray(1)
  if ((flags & FLAG_DEFLATE) === 0) return rest
  try {
    return await crypto.inflateRaw(rest, limit)
  } catch (error) {
    throw error instanceof CryptoError ? new FrameError(error.fault, error.message) : error
  }
}

/** The first failure of a direction, kept for every later call. */
class Ended {
  private first: FrameError | null = null

  check(): void {
    if (this.first !== null) throw this.first
  }

  async record<T>(step: () => Promise<T>): Promise<T> {
    try {
      return await step()
    } catch (error) {
      const fault =
        error instanceof FrameError
          ? error
          : error instanceof CryptoError
            ? new FrameError(error.fault, error.message)
            : new FrameError('malformed', String(error))
      this.first ??= fault
      throw fault
    }
  }
}

async function rekeyDue(cipher: CipherState, every: bigint): Promise<void> {
  if (cipher.nonce % every === 0n) await cipher.rekey()
}

export class Sealer {
  private readonly ended = new Ended()

  constructor(
    private readonly crypto: Crypto,
    private readonly cipher: CipherState,
    private readonly options: FrameOptions = DEFAULT_OPTIONS,
  ) {}

  async seal(body: Uint8Array): Promise<Uint8Array> {
    this.ended.check()
    return this.ended.record(async () => {
      if (body.length > this.options.maxBodyBytes) {
        throw new FrameError('too_large', 'a body is over the limit')
      }
      const frame = await this.cipher.encrypt(
        await encodeBody(this.crypto, body, this.options.deflate),
      )
      await rekeyDue(this.cipher, this.options.rekeyEvery)
      return frame
    })
  }
}

export class Opener {
  private readonly ended = new Ended()

  constructor(
    private readonly crypto: Crypto,
    private readonly cipher: CipherState,
    private readonly options: FrameOptions = DEFAULT_OPTIONS,
  ) {}

  async open(frame: Uint8Array): Promise<Uint8Array> {
    this.ended.check()
    return this.ended.record(async () => {
      if (frame.length > this.options.maxBodyBytes + 1 + TAG_BYTES) {
        throw new FrameError('too_large', 'a frame is over the limit')
      }
      if (frame.length < TAG_BYTES)
        throw new FrameError('malformed', 'a frame is shorter than its tag')
      let plaintext: Uint8Array
      try {
        plaintext = await this.cipher.decrypt(frame)
      } finally {
        // The counter moved whether or not the frame opened, so the rekey is due all the same.
        await rekeyDue(this.cipher, this.options.rekeyEvery)
      }
      return decodeBody(this.crypto, plaintext, this.options.maxBodyBytes)
    })
  }
}

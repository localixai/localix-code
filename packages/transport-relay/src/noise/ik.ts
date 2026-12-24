/**
 * `Noise_IK_25519_AESGCM_SHA256`, the initiator's side (localixd `docs/link.md`, "Opening: IK"):
 * the page opens a stream to a machine whose static key its checked trust log holds. Message 1 is
 * `e, es, s, ss` with the page's payload, message 2 the machine's `e, ee, se` with its own; then
 * one cipher each way, every one from its first message. The prologue is `localix-e2e/1`, a zero
 * byte, and the frame's header `0x01`, so nothing sent in the clear changes unseen. A handshake is
 * finished once: an answer read twice, or after a failure, is refused, and nothing falls back to
 * another pattern or to plain text.
 */
import type { AgreementKey, Crypto } from '../crypto/port.ts'
import { concat, utf8 } from '../protocol/bytes.ts'
import { CipherState } from './cipher.ts'
import { Symmetric } from './symmetric.ts'

const NAME = 'Noise_IK_25519_AESGCM_SHA256'
/** The first byte of an opening frame: the handshake is `IK`. */
export const IK_HEADER = 0x01
const KEY_BYTES = 32
const TAG_BYTES = 16
/** Noise's bound on a message. */
const MAX_MESSAGE = 65_535

export const ikPrologue = (): Uint8Array =>
  concat(utf8('localix-e2e/1'), Uint8Array.of(0, IK_HEADER))

export class HandshakeError extends Error {
  constructor(detail: string) {
    super(`handshake: ${detail}`)
  }
}

export interface IkStart {
  /** The page's static Noise key. */
  readonly local: AgreementKey
  /** The machine's static key, as the checked log holds it. */
  readonly remote: Uint8Array
  /** A fresh ephemeral key: one handshake's alone. */
  readonly ephemeral: AgreementKey
  readonly prologue: Uint8Array
}

/** The handshake once finished: a cipher each way, the machine's payload, the handshake hash. */
export interface Finished {
  readonly send: CipherState
  readonly receive: CipherState
  readonly payload: Uint8Array
  readonly hash: Uint8Array
}

/** The page after message 1, waiting for the machine's answer. Finished once. */
export class IkAwaiting {
  private spent = false

  constructor(
    private readonly crypto: Crypto,
    private readonly start: IkStart,
    private readonly symmetric: Symmetric,
  ) {}

  /** Message 2 read: the session. `HandshakeError` for one that is cut, or read again;
   *  `CryptoError` `decrypt` for one another key answered or the relay changed. */
  async finish(reply: Uint8Array): Promise<Finished> {
    if (this.spent) throw new HandshakeError('the answer was read already')
    this.spent = true
    if (reply.length < KEY_BYTES + TAG_BYTES) throw new HandshakeError('the answer is cut')
    const { crypto, start, symmetric } = this
    const theirs = reply.slice(0, KEY_BYTES)
    await symmetric.mixHash(theirs)
    await symmetric.mixKey(await crypto.agree(start.ephemeral, theirs))
    await symmetric.mixKey(await crypto.agree(start.local, theirs))
    const payload = await symmetric.decryptAndHash(reply.slice(KEY_BYTES))
    const [toMachine, toPage] = await symmetric.split()
    return {
      send: new CipherState(crypto, toMachine),
      receive: new CipherState(crypto, toPage),
      payload,
      hash: symmetric.hash,
    }
  }
}

/** Message 1 to the machine with `payload`, and the state that waits for its answer. */
export async function beginIk(
  crypto: Crypto,
  start: IkStart,
  payload: Uint8Array,
): Promise<{ readonly first: Uint8Array; readonly awaiting: IkAwaiting }> {
  const symmetric = await Symmetric.start(crypto, NAME)
  await symmetric.mixHash(start.prologue)
  await symmetric.mixHash(start.remote)
  const ours = start.ephemeral.public
  await symmetric.mixHash(ours)
  await symmetric.mixKey(await crypto.agree(start.ephemeral, start.remote))
  const sealedStatic = await symmetric.encryptAndHash(start.local.public)
  await symmetric.mixKey(await crypto.agree(start.local, start.remote))
  const sealedPayload = await symmetric.encryptAndHash(payload)
  const first = concat(ours, sealedStatic, sealedPayload)
  if (first.length > MAX_MESSAGE) throw new HandshakeError('message 1 is past 65535 bytes')
  return { first, awaiting: new IkAwaiting(crypto, start, symmetric) }
}

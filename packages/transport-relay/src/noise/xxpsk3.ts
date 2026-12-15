/**
 * `Noise_XXpsk3_25519_AESGCM_SHA256`, the initiator's side (localixd `docs/link.md`, "Pairing:
 * XXpsk3"): a page pairs with a machine under a code's pre-shared key and learns the machine's
 * static key from it. Message 1 is `e` (an empty payload, sealed: with a pre-shared key `e` mixes
 * the key), message 2 the machine's `e, ee, s, es`, message 3 the page's `s, se, psk` with its
 * name; then one cipher each way. The prologue is `localix-e2e/1`, a zero byte and the frame's
 * header, `0x02` and the code's nameplate. Each step is taken once, in order; nothing falls back
 * to another pattern or to plain text.
 */
import type { AgreementKey, Crypto } from '../crypto/port.ts'
import { concat, utf8 } from '../protocol/bytes.ts'
import { CipherState } from './cipher.ts'
import type { Finished } from './ik.ts'
import { HandshakeError } from './ik.ts'
import { Symmetric } from './symmetric.ts'

const NAME = 'Noise_XXpsk3_25519_AESGCM_SHA256'
/** The first byte of a pairing frame: the handshake is `XXpsk3`, a nameplate follows. */
const PAIR_HEADER = 0x02
const KEY_BYTES = 32
const TAG_BYTES = 16
const NAMEPLATE_BYTES = 16

/** A pairing frame's clear header: `0x02` and the code's nameplate. */
export function pairHeader(nameplate: Uint8Array): Uint8Array {
  if (nameplate.length !== NAMEPLATE_BYTES) throw new HandshakeError('a nameplate is 16 bytes')
  return concat(Uint8Array.of(PAIR_HEADER), nameplate)
}

export const pairPrologue = (nameplate: Uint8Array): Uint8Array =>
  concat(utf8('localix-e2e/1'), Uint8Array.of(0), pairHeader(nameplate))

export interface PairStart {
  /** The page's static Noise key, which the machine keeps as the paired device's. */
  readonly local: AgreementKey
  /** A fresh ephemeral key: one handshake's alone. */
  readonly ephemeral: AgreementKey
  /** The code's pre-shared key. */
  readonly psk: Uint8Array
  readonly prologue: Uint8Array
}

/** The machine's answer read: its static key, and message 3 made from the page's name. */
export interface Answered {
  /** The machine's static key, to pin for every later `IK`. */
  readonly machine: Uint8Array
  /** Message 3 with `hello`, and the finished handshake. */
  readonly third: (hello: Uint8Array) => Promise<{ third: Uint8Array; finished: Finished }>
}

/** The page after message 1, waiting for message 2. Each step is taken once. */
export class PairAwaiting {
  private step: 'answer' | 'third' | 'spent' = 'answer'

  constructor(
    private readonly crypto: Crypto,
    private readonly start: PairStart,
    private readonly symmetric: Symmetric,
  ) {}

  /** Message 2 read. `HandshakeError` for one cut or read twice; `CryptoError` `decrypt` for one
   *  made under another code or changed on its way. */
  async answer(reply: Uint8Array): Promise<Answered> {
    if (this.step !== 'answer') throw new HandshakeError('the answer was read already')
    this.step = 'spent'
    if (reply.length < KEY_BYTES * 2 + TAG_BYTES * 2) throw new HandshakeError('the answer is cut')
    const { crypto, start, symmetric } = this
    const theirs = reply.slice(0, KEY_BYTES)
    await symmetric.mixHash(theirs)
    await symmetric.mixKey(theirs)
    await symmetric.mixKey(await crypto.agree(start.ephemeral, theirs))
    const machine = await symmetric.decryptAndHash(
      reply.slice(KEY_BYTES, KEY_BYTES * 2 + TAG_BYTES),
    )
    await symmetric.mixKey(await crypto.agree(start.ephemeral, machine))
    await symmetric.decryptAndHash(reply.slice(KEY_BYTES * 2 + TAG_BYTES))
    this.step = 'third'
    return { machine, third: (hello) => this.third(theirs, hello) }
  }

  private async third(
    theirs: Uint8Array,
    hello: Uint8Array,
  ): Promise<{ third: Uint8Array; finished: Finished }> {
    if (this.step !== 'third') throw new HandshakeError('message 3 was made already')
    this.step = 'spent'
    const { crypto, start, symmetric } = this
    const sealedStatic = await symmetric.encryptAndHash(start.local.public)
    await symmetric.mixKey(await crypto.agree(start.local, theirs))
    await symmetric.mixKeyAndHash(start.psk)
    const sealedHello = await symmetric.encryptAndHash(hello)
    const [toMachine, toPage] = await symmetric.split()
    return {
      third: concat(sealedStatic, sealedHello),
      finished: {
        send: new CipherState(crypto, toMachine),
        receive: new CipherState(crypto, toPage),
        payload: new Uint8Array(),
        hash: symmetric.hash,
      },
    }
  }
}

/** Message 1 to the machine (an empty payload), and the state that waits for its answer. */
export async function beginPair(
  crypto: Crypto,
  start: PairStart,
): Promise<{ readonly first: Uint8Array; readonly awaiting: PairAwaiting }> {
  const symmetric = await Symmetric.start(crypto, NAME)
  await symmetric.mixHash(start.prologue)
  const ours = start.ephemeral.public
  await symmetric.mixHash(ours)
  await symmetric.mixKey(ours)
  const sealed = await symmetric.encryptAndHash(new Uint8Array())
  return { first: concat(ours, sealed), awaiting: new PairAwaiting(crypto, start, symmetric) }
}

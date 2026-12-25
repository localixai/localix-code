/**
 * A machine opened to by `IK` (localixd `docs/link.md`, "Opening: IK"): message 1 under a fresh
 * ephemeral key, carrying the page's `acp` channel with its `params` and first texts, sent on
 * `frames` behind the clear header; what comes back waits for the machine's answer.
 */
import { Dialled } from '../channels/dialled.ts'
import type { AgreementKey, Crypto } from '../crypto/port.ts'
import type { IkAwaiting } from '../noise/ik.ts'
import { IK_HEADER, beginIk, ikPrologue } from '../noise/ik.ts'
import { concat, plain, utf8 } from '../protocol/bytes.ts'
import type { Frames } from './relay.ts'

export interface OpenIk {
  readonly frames: Frames
  /** The page's static Noise key. */
  readonly own: AgreementKey
  /** The machine's static key. */
  readonly remote: Uint8Array
  /** The `acp` channel's params (`trust/payload.ts`). */
  readonly params: Uint8Array
  /** The channel's first message: the `initialize`. */
  readonly first: string
  /** What goes with it in message 1 (`ahead.ts`). */
  readonly ahead?: readonly string[]
}

export async function openIk(
  crypto: Crypto,
  { frames, own, remote, params, first, ahead = [] }: OpenIk,
): Promise<{ readonly dialled: Dialled; readonly awaiting: IkAwaiting }> {
  const start = {
    local: own,
    remote,
    ephemeral: await crypto.agreementKey(),
    prologue: ikPrologue(),
  }
  const { dialled, payload } = await Dialled.open(crypto, params, utf8(first), ahead.map(utf8))
  const sent = await beginIk(crypto, start, payload)
  frames.socket.send(plain(concat(Uint8Array.of(IK_HEADER), sent.first)))
  return { dialled, awaiting: sent.awaiting }
}

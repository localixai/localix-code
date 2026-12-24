/**
 * Pairing this page with the localixd of its own computer by a code (localixd `docs/link.md`,
 * "Pairing codes", "Pairing: XXpsk3", "The same stream on this machine"): `localixd devices add`
 * on the computer holds an invite for the code; the page opens the daemon's loopback port, sends
 * `0x02 || nameplate || message 1`, reads the machine's static key from message 2, and sends
 * message 3 with its name. A wrong code is seen by the machine only at message 3, so the page
 * then sends an `initialize` as the first sealed frame and waits for the answer: an answer is the
 * proof that the machine let it in, and only then is there a pairing to keep. No relay, token or
 * account is needed, the page's origin is asked nothing, and the code is never kept.
 */
import { initializeParams } from '@localix-ai/localixd-sdk'

import { Dialled } from '../channels/dialled.ts'
import type { BareAgreement, Crypto } from '../crypto/port.ts'
import type { Finished } from '../noise/ik.ts'
import { beginPair, pairHeader, pairPrologue } from '../noise/xxpsk3.ts'
import { concat, plain, utf8 } from '../protocol/bytes.ts'
import { pairingCode, pairingKeys } from '../protocol/identity.ts'
import { reachLocal } from './local.ts'
import type { Frames } from './relay.ts'
import { E2E_FAILED, sealedStream } from './sealed-stream.ts'

/** A daemon of this computer the page paired with: all bytes, for the host's own store. */
export interface Paired {
  /** The daemon's static Noise key, from the pairing: every later stream is opened to it alone. */
  readonly machine: Uint8Array
  /** The page's own keys, which the daemon knows this device by. */
  readonly own: BareAgreement
}

/** Why a pairing did not happen, each a thing the person can act on. */
export type PairFailure =
  /** What was typed is not a code. */
  | 'not_a_code'
  /** No localixd answers on the port. */
  | 'unreachable'
  /** The daemon holds no invite for the code: never made, used, or past its ten minutes. */
  | 'no_invite'
  /** The code's invite is there but the code was not its own. */
  | 'wrong_code'
  /** The daemon answered in a way the contract does not allow. */
  | 'protocol'

export class PairError extends Error {
  constructor(
    readonly failure: PairFailure,
    detail: string,
  ) {
    super(`pair: ${failure}: ${detail}`)
  }
}

/** The daemon's close when it holds no invite under the nameplate. */
const NO_INVITE = 4403
/** How long each answer of a daemon on this computer is waited for. */
const ANSWER_MS = 10_000

export interface PairAsk {
  /** The daemon's `/v1/local`, `ws://127.0.0.1:<port>/v1/local`. */
  readonly address: string
  /** The code `localixd devices add` showed, as typed. */
  readonly code: string
  /** What the daemon calls this page's device, where the invite gave it no name. */
  readonly name: string
}

/** Pairs with the daemon at `ask.address`; the pairing to keep, or a `PairError` saying why not. */
export async function pairThisComputer(crypto: Crypto, ask: PairAsk): Promise<Paired> {
  const code = pairingCode(ask.code)
  if (code === null) throw new PairError('not_a_code', 'a code is twelve letters and digits')
  const [{ nameplate, psk }, own] = await Promise.all([
    pairingKeys(crypto, code),
    crypto.bareAgreement(),
  ])
  const frames = await reachLocal(ask.address)
  if (frames === null) throw new PairError('unreachable', `nothing answers at ${ask.address}`)
  // Whatever step it stands at, a daemon that says nothing more is not waited for.
  const timer = setTimeout(() => frames.socket.close(1000), ANSWER_MS)
  try {
    const { first, awaiting } = await beginPair(crypto, {
      local: await crypto.agreementOf(own),
      ephemeral: await crypto.agreementKey(),
      psk,
      prologue: pairPrologue(nameplate),
    })
    frames.socket.send(plain(concat(pairHeader(nameplate), first)))
    const answered = await awaiting.answer(await reply(frames))
    const { third, finished } = await answered.third(utf8(JSON.stringify({ name: ask.name })))
    frames.socket.send(plain(third))
    await letIn(crypto, frames, finished)
    return { machine: answered.machine, own }
  } catch (error) {
    throw error instanceof PairError ? error : new PairError('protocol', String(error))
  } finally {
    clearTimeout(timer)
    frames.socket.close(1000)
  }
}

/** Message 2 as the daemon sent it. */
async function reply(frames: Frames): Promise<Uint8Array> {
  const heard = await frames.next()
  if (heard instanceof Uint8Array) return heard
  if (heard !== null) throw new PairError('protocol', 'a text answer')
  const code = frames.closed()
  throw code === NO_INVITE
    ? new PairError('no_invite', 'no invite holds this code')
    : new PairError('protocol', `closed ${String(code)} before message 2`)
}

/** Sends the SDK's `initialize` sealed and waits for the machine's first sealed frame. */
async function letIn(crypto: Crypto, frames: Frames, finished: Finished): Promise<void> {
  // A pairing's device opens its `acp` channel in its first record (localixd `docs/channels.md`).
  const params = initializeParams({ name: 'localix-code-pairing', version: '1' })
  const initialize = JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params })
  const { dialled, payload } = await Dialled.open(crypto, new Uint8Array(0), utf8(initialize))
  return new Promise((done, failed) => {
    sealedStream(
      crypto,
      { frames, finished, dialled, first: payload },
      {
        message: () => done(),
        ended: (closed) =>
          failed(
            closed === E2E_FAILED
              ? new PairError('wrong_code', 'the code is not the invite’s')
              : new PairError('protocol', `closed ${String(closed)} before the answer`),
          ),
      },
    )
  })
}

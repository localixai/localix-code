/**
 * Pairing this page with the localixd of its own computer by a code (localixd `docs/link.md`,
 * "Pairing codes", "Pairing: XXpsk3", "The same stream on this machine"): `localixd devices add`
 * on the computer holds an invite for the code; the page opens the daemon's loopback port, sends
 * `0x02 || nameplate || message 1`, reads the machine's static key from message 2, and sends
 * message 3 with its name. A wrong code is seen by the machine only at message 3, so the page
 * then sends its `initialize` as the first sealed frame and waits for the answer: an answer is the
 * proof that the machine let it in, and only then is the machine's key pinned (`paired.ts`). No
 * relay, token or account is needed, and the code is never kept.
 */
import { initializeParams } from '@localix-ai/localixd-sdk'

import type { Crypto } from '../crypto/port.ts'
import { HandshakeError } from '../noise/ik.ts'
import { beginPair, pairHeader, pairPrologue } from '../noise/xxpsk3.ts'
import { concat, utf8 } from '../protocol/bytes.ts'
import { pairingCode, pairingKeys } from '../protocol/identity.ts'
import { reachLocal } from './local.ts'
import type { Paired } from './paired.ts'
import { pairedKeys, pin } from './paired.ts'
import { type Served, sealedStream } from './sealed-stream.ts'
import { Dialled } from '../channels/dialled.ts'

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
/** The daemon's close when message 3 does not open under the code. */
const E2E_FAILED = 4400

export interface PairAsk {
  /** The daemon's `/v1/local`, `ws://127.0.0.1:<port>/v1/local`. */
  readonly address: string
  /** The code `localixd devices add` showed, as typed. */
  readonly code: string
  /** What the daemon calls this page's device. */
  readonly name: string
}

/** Pairs with the daemon at `ask.address`; the pairing pinned, or a `PairError` saying why not. */
export async function pairThisComputer(crypto: Crypto, ask: PairAsk): Promise<Paired> {
  const code = pairingCode(ask.code)
  if (code === null) throw new PairError('not_a_code', 'a code is twelve letters and digits')
  const [{ nameplate, psk }, keys] = await Promise.all([
    pairingKeys(crypto, code),
    pairedKeys(crypto, ask.address),
  ])
  const frames = await reachLocal(ask.address)
  if (frames === null) throw new PairError('unreachable', `nothing answers at ${ask.address}`)
  try {
    const start = {
      local: keys.agreement,
      ephemeral: await crypto.agreementKey(),
      psk,
      prologue: pairPrologue(nameplate),
    }
    const { first, awaiting } = await beginPair(crypto, start)
    frames.socket.send(concat(pairHeader(nameplate), first).slice())
    const reply = await frames.next()
    if (reply === null) {
      const closed = frames.closed()
      throw closed === NO_INVITE
        ? new PairError('no_invite', 'no invite holds this code')
        : new PairError('protocol', `closed ${String(closed)} before message 2`)
    }
    if (typeof reply === 'string') throw new PairError('protocol', 'a text answer')
    const answered = await awaiting.answer(reply)
    const { third, finished } = await answered.third(utf8(JSON.stringify({ name: ask.name })))
    frames.socket.send(third.slice())
    await answeredInitialize(crypto, frames, finished)
    const paired = { address: ask.address, machine: answered.machine }
    await pin(paired)
    return paired
  } catch (error) {
    if (error instanceof PairError) throw error
    if (error instanceof HandshakeError) throw new PairError('protocol', error.message)
    throw new PairError('protocol', String(error))
  } finally {
    frames.socket.close(1000)
  }
}

/** Sends the SDK's `initialize` sealed and waits for the machine's first sealed frame. */
async function answeredInitialize(
  crypto: Crypto,
  frames: Served['frames'],
  finished: Served['finished'],
): Promise<void> {
  // A pairing's device opens its `acp` channel in its first record (localixd `docs/channels.md`).
  const params = initializeParams({ name: 'localix-web-pairing', version: '0.1.0' })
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

/**
 * The admission machine's effects carried out (`core/admission.ts`; localixd `docs/link.md`,
 * "A browser"): a ticket asked (with the bearer, or of the account's asks), the socket opened
 * with it and the subprotocol, the challenge signed by the device key over the relay's address
 * and the SHA-256 of the token the ticket was asked with (the digest that came with the ticket),
 * the proof sent. Each result goes back as an event of its attempt; this file decides nothing.
 */
import type {
  Admission,
  AdmissionEffect,
  AdmissionEvent,
  AdmissionFailure,
} from '../core/admission.ts'
import { IDLE, dueOf, step } from '../core/admission.ts'
import type { Crypto, SigningKey } from '../crypto/port.ts'
import type { Purpose } from '../protocol/admission.ts'
import { SUBPROTOCOL, proofFrame, relayAddress, socketAddress } from '../protocol/admission.ts'
import { proofMessage } from '../protocol/identity.ts'
import { Inbox } from './inbox.ts'
import type { Frames, Given, Reach } from './relay.ts'
import { RelayError, framesOf, ticket } from './relay.ts'

/** Where an admission goes and with which key. */
export interface AdmissionAsk {
  readonly path: string
  readonly purpose: Purpose
  readonly key: SigningKey
  /** A ticket asked before (`ticket-ahead.ts`); none, or one that fails, and one is asked now. */
  readonly ahead?: Promise<Given> | null
}

/** The effects of one admission, carried out; its socket once opened. */
export class AdmissionCarrier {
  frames: Frames | null = null
  /** The digest that came with each attempt's ticket: what its proof is signed over. */
  private readonly digests = new Map<number, Uint8Array>()

  constructor(
    private readonly crypto: Crypto,
    private readonly reach: Reach,
    private readonly ask: AdmissionAsk,
    private readonly tell: (event: AdmissionEvent) => void,
  ) {}

  carry(effect: AdmissionEffect): void {
    const effects: {
      readonly [K in AdmissionEffect['kind']]: (e: Extract<AdmissionEffect, { kind: K }>) => void
    } = {
      ask_ticket: (e) => void this.askTicket(e.attempt, e.purpose),
      open: (e) => this.open(e.attempt, e.ticket),
      sign: (e) => void this.prove(e.attempt, e.challenge),
      send: (e) => this.frames?.socket.send(e.text),
      close: () => this.frames?.socket.close(),
    }
    ;(effects[effect.kind] as (e: AdmissionEffect) => void)(effect)
  }

  private async askTicket(attempt: number, purpose: Purpose): Promise<void> {
    try {
      const ahead = await this.ask.ahead?.catch(() => null)
      const given = ahead ?? (await ticket(this.crypto, this.reach, purpose))
      this.digests.set(attempt, given.tokenHash)
      this.tell({ kind: 'ticket', attempt, ticket: given.ticket.ticket })
    } catch (error) {
      const refused = error instanceof RelayError ? error : null
      this.tell({
        kind: 'refused',
        attempt,
        status: refused?.status ?? 0,
        retryAfter: refused?.retryAfter ?? null,
        named: refused?.named ?? false,
      })
    }
  }

  private open(attempt: number, given: string): void {
    let socket: WebSocket
    try {
      socket = new WebSocket(socketAddress(this.reach.relay, this.ask.path, given), SUBPROTOCOL)
    } catch {
      return this.tell({ kind: 'closed', attempt, code: 0, reason: '' })
    }
    const frames = framesOf(socket)
    this.frames = frames
    void frames.next().then((frame) =>
      this.tell(
        frame === null
          ? { kind: 'closed', attempt, code: frames.closed() ?? 0, reason: frames.reason() }
          : // Bytes before the proof are no challenge.
            { kind: 'frame', attempt, text: typeof frame === 'string' ? frame : '' },
      ),
    )
  }

  private async prove(attempt: number, challenge: Uint8Array): Promise<void> {
    const tokenHash = this.digests.get(attempt)
    this.digests.delete(attempt)
    // A challenge with no ticket before it is not this attempt's: nothing is signed.
    if (tokenHash === undefined) return
    try {
      const message = proofMessage(relayAddress(this.reach.relay), challenge, tokenHash)
      const signature = await this.crypto.sign(this.ask.key, message)
      this.tell({ kind: 'signed', attempt, proof: proofFrame(this.ask.key.public, signature) })
    } catch {
      this.tell({ kind: 'closed', attempt, code: 0, reason: '' })
    }
  }
}

const failureStatus = (failure: AdmissionFailure): number =>
  'status' in failure ? failure.status : 'code' in failure ? failure.code : 0

/** A socket to `ask.path`, admitted by `ask.key`: the admission machine run to its end alone
 *  (an enrolment's socket; a stream's is the connection machine's). */
export async function admitted(
  crypto: Crypto,
  reach: Reach,
  ask: AdmissionAsk,
  signal?: AbortSignal,
): Promise<Frames> {
  if (signal?.aborted) throw new RelayError(0, 'aborted')
  const inbox = new Inbox<AdmissionEvent>()
  const carrier = new AdmissionCarrier(crypto, reach, ask, (event) => inbox.tell(event))
  let state: Admission = IDLE
  const onAbort = (): void => {
    carrier.frames?.socket.close(1000)
    inbox.tell({ kind: 'closed', attempt: 1, code: 0, reason: '' })
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  inbox.tell({ kind: 'start', attempt: 1, purpose: ask.purpose })
  try {
    for (;;) {
      const event = (await inbox.next(dueOf(state))) ?? { kind: 'due' }
      const next = step(state, event, performance.now())
      state = next.state
      for (const effect of next.effects) carrier.carry(effect)
      if (state.stage === 'admitted' && carrier.frames) return carrier.frames
      if (state.stage === 'failed')
        throw new RelayError(failureStatus(state.failure), state.failure.why)
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}

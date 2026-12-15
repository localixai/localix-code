/**
 * The newcomer's side of an enrolment (localixd `docs/trust.md`, "Enrolment"), for a page that
 * asks to join its account's log. It commits to an ephemeral key and asks; takes the first
 * approver's signed key; reveals its own with proofs and shows the code; then waits for its own
 * entry in the log. Its ephemeral key never leaves it before the approver's is signed and seen.
 * Sans-IO: the caller gives it the moments (milliseconds), the frames heard and the log as it
 * grows, carries out what it returns, and arms one timer for `nextDue`.
 */
import type { AgreementKey, Crypto, SigningKey } from '../crypto/port.ts'
import { unhex } from '../protocol/bytes.ts'
import { recordPopMessage } from './entry.ts'
import type { Frame, Reason, Request } from './frames.ts'
import { accMessage, code, commitment, sasPopMessage, transcriptHash } from './sas.ts'
import type { State } from './state.ts'

/** The whole enrolment and each step, as the relay holds them too. */
export const WHOLE_MS = 5 * 60_000
export const STEP_MS = 60_000

export type Out =
  | { readonly kind: 'send'; readonly frame: Frame }
  | { readonly kind: 'show'; readonly code: number }
  | { readonly kind: 'joined' }
  /** Another key took this page's name in the log while it waited: someone else's device. */
  | { readonly kind: 'impostor'; readonly id: string }
  | { readonly kind: 'ended'; readonly reason: Reason }

/** `checking` holds while an `acc` is verified: a second `acc` then is not looked at, and a
 *  cancel or a deadline that comes meanwhile wins over the check's late result. */
type Stage = 'asked' | 'checking' | 'showing' | 'joining' | 'ended'

export interface NewcomerDevice {
  readonly key: SigningKey
  readonly noise: Uint8Array
  readonly name: string
  readonly platform: string
}

/** Where an enrolment starts: when, its request's id, the page's keys, the log it joins (hex)
 *  and the ephemeral key its code is agreed with. */
export interface Start {
  readonly now: number
  readonly rid: Uint8Array
  readonly device: NewcomerDevice
  readonly log: string
  readonly ephemeral: AgreementKey
}

/** The stages a `done` may come in: the machine may write the entry before the code shows. */
const DONE_FROM: ReadonlySet<Stage> = new Set(['asked', 'checking', 'showing'])

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, at) => byte === b[at])

export class Newcomer {
  private stage: Stage = 'asked'
  private readonly whole: number
  private step: number | null = null

  private constructor(
    private readonly crypto: Crypto,
    private readonly start: Start,
    private readonly request: Request,
  ) {
    this.whole = start.now + WHOLE_MS
  }

  /** A newcomer that asks to join `start.log`; its first out is the `req` to send. */
  static async start(crypto: Crypto, start: Start): Promise<[Newcomer, Out]> {
    const { rid, device, ephemeral } = start
    const { noise, name, platform } = device
    const sign = device.key.public
    const commit = await commitment(crypto, rid, sign, ephemeral.public)
    const request: Request = { rid, sign, noise, name, platform, commit }
    return [
      new Newcomer(crypto, start, request),
      { kind: 'send', frame: { step: 'req', ...request } },
    ]
  }

  get ended(): boolean {
    return this.stage === 'ended'
  }

  get nextDue(): number | null {
    return this.ended ? null : Math.min(this.whole, this.step ?? this.whole)
  }

  /** A frame the relay passed on; `approver` is the signing key the log holds for the `acc`'s
   *  signer, or null when it holds none. */
  async heard(now: number, frame: Frame, approver: Uint8Array | null): Promise<Out[]> {
    if (!same(frame.rid, this.request.rid) || this.ended) return []
    if (frame.step === 'cancel') {
      this.stage = 'ended'
      return [{ kind: 'ended', reason: frame.reason }]
    }
    if (this.stage === 'asked' && frame.step === 'acc') {
      this.stage = 'checking'
      const settle = await this.accepted(frame.eph, frame.sig, approver)
      // A cancel, a deadline or `done` that came during the check wins over its late result.
      return this.stage === 'checking' ? settle() : []
    }
    if (DONE_FROM.has(this.stage) && frame.step === 'done') {
      this.stage = 'joining'
      this.step = now + STEP_MS
    }
    return []
  }

  /** What an `acc` leads to, worked out first and applied only by the caller's `settle`. */
  private async accepted(
    eph: Uint8Array,
    sig: Uint8Array,
    approver: Uint8Array | null,
  ): Promise<() => Out[]> {
    const { crypto, request } = this
    const message = accMessage(request.rid, request.commit, eph)
    if (approver === null || !(await crypto.verify(approver, message, sig)))
      return () => this.end('commitment')
    const shared = await crypto.agree(this.start.ephemeral, eph).catch(() => null)
    if (shared === null) return () => this.end('commitment')
    const ours = this.start.ephemeral.public
    const transcript = await transcriptHash(crypto, {
      ...request,
      approver,
      newcomerEphemeral: ours,
      approverEphemeral: eph,
    })
    const six = await code(crypto, shared, transcript)
    const log = unhex(this.start.log) ?? new Uint8Array()
    const entryPop = await crypto.sign(this.start.device.key, recordPopMessage(log, request))
    const pop = await crypto.sign(this.start.device.key, sasPopMessage(transcript))
    return () => {
      this.stage = 'showing'
      this.step = null
      return [
        { kind: 'send', frame: { step: 'rev', rid: request.rid, eph: ours, pop, entryPop } },
        { kind: 'show', code: six },
      ]
    }
  }

  /** The log grew: this page is in it (joined), or another key under its name (an impostor). */
  logGrew(state: State): Out[] {
    const out: Out[] = []
    for (const [id, { record }] of state.devices) {
      if (same(record.sign, this.request.sign) && same(record.noise, this.request.noise)) {
        if (!this.ended) {
          this.stage = 'ended'
          out.push({ kind: 'joined' })
        }
      } else if (record.name === this.request.name && !same(record.sign, this.request.sign)) {
        out.push({ kind: 'impostor', id })
      }
    }
    return out
  }

  due(now: number): Out[] {
    const due = this.nextDue
    return due === null || now < due ? [] : this.end('timeout')
  }

  /** The person gave up. */
  cancel(): Out[] {
    return this.ended ? [] : this.end('user')
  }

  private end(reason: Reason): Out[] {
    this.stage = 'ended'
    return [
      { kind: 'send', frame: { step: 'cancel', rid: this.request.rid, reason } },
      { kind: 'ended', reason },
    ]
  }
}

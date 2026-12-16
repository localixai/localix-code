/**
 * The newcomer's side of an enrolment (localixd `docs/trust.md`, "Enrolment"; the relay's
 * `docs/RELAY.md`, "Enrollment"), for a page that asks to join its account's log. It commits to an
 * ephemeral key and asks; takes the first approver's signed key; has it kept (`keep`) before it
 * reveals its own with proofs and shows the code; then waits for its own entry in the log. Its
 * ephemeral key never leaves it before the approver's is signed and seen. The request is the
 * relay's to keep: a page that comes back (a reload, a dropped socket) asks again with the
 * identical `req` and the `acc` it kept (`Start.kept`), is told where the request stands
 * (`held`, and the deadline that now applies), and is bound to that one approver and key: no
 * other `acc` is taken, and a `rev` the relay holds already is not sent again. Sans-IO: the caller
 * gives it the moments (milliseconds), the frames heard and the log as it grows, carries out what
 * it returns, and arms one timer for `nextDue`.
 */
import type { AgreementKey, Crypto, SigningKey } from '../crypto/port.ts'
import { unhex } from '../protocol/bytes.ts'
import { recordPopMessage } from './entry.ts'
import type { Frame, HeldStage, Reason, Request } from './frames.ts'
import { accMessage, code, commitment, sasPopMessage, transcriptHash } from './sas.ts'
import type { State } from './state.ts'

/** The whole enrolment and each step, as the relay holds them too. */
export const WHOLE_MS = 5 * 60_000
export const STEP_MS = 60_000

/** The approver's `acc` this request took: kept before the reveal, so a page that comes back is
 *  bound to it. */
export interface Accepted {
  readonly signer: string
  readonly eph: Uint8Array
  readonly sig: Uint8Array
}

export type Out =
  | { readonly kind: 'send'; readonly frame: Frame }
  /** The `acc` taken: kept before anything after it goes out. */
  | { readonly kind: 'keep'; readonly accepted: Accepted }
  /** The deadline that applies to the request now (the caller's clock), as the relay said it. */
  | { readonly kind: 'until'; readonly at: number }
  | { readonly kind: 'show'; readonly code: number; readonly until: number }
  | { readonly kind: 'joined' }
  /** Another key took this page's name in the log while it waited: someone else's device. */
  | { readonly kind: 'impostor'; readonly id: string }
  | { readonly kind: 'ended'; readonly reason: Reason; readonly retryAfterMs?: number }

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
  /** The `acc` a request asked again had taken before; null for a request not accepted yet. */
  readonly kept?: Accepted | null
}

/** The stages a `done` may come in: the machine may write the entry before the code shows. */
const DONE_FROM: ReadonlySet<Stage> = new Set(['asked', 'checking', 'showing'])

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, at) => byte === b[at])

const sameAcc = (a: Accepted, b: Accepted) =>
  a.signer === b.signer && same(a.eph, b.eph) && same(a.sig, b.sig)

export class Newcomer {
  private stage: Stage = 'asked'
  private whole: number
  private step: number | null = null
  /** Where the relay last said the request stands; null before its `held`. */
  private held: HeldStage | null = null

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
      const wait = frame.retryAfterMs === undefined ? {} : { retryAfterMs: frame.retryAfterMs }
      return [{ kind: 'ended', reason: frame.reason, ...wait }]
    }
    if (frame.step === 'held') return this.heldAt(now, frame.stage, frame.leftMs)
    if (this.stage === 'asked' && frame.step === 'acc') return this.took(frame, approver)
    if (DONE_FROM.has(this.stage) && frame.step === 'done') {
      this.stage = 'joining'
      this.step = now + STEP_MS
    }
    return []
  }

  /** The relay's word on the request: where it stands, and the deadline that now applies. */
  private heldAt(now: number, stage: HeldStage, leftMs: number): Out[] {
    this.held = stage
    this.whole = now + leftMs
    if (this.stage !== 'joining') this.step = null
    return [{ kind: 'until', at: this.whole }]
  }

  /** An `acc`: one other than the kept one is not looked at; one the relay says was revealed to
   *  with none kept cannot be finished, and the request is given up. */
  private async took(
    frame: Extract<Frame, { step: 'acc' }>,
    approver: Uint8Array | null,
  ): Promise<Out[]> {
    const kept = this.start.kept ?? null
    if (kept !== null && !sameAcc(kept, frame)) return []
    if (kept === null && this.held === 'revealed') return this.end('user')
    this.stage = 'checking'
    const settle = await this.accepted(frame, approver)
    // A cancel, a deadline or `done` that came during the check wins over its late result.
    return this.stage === 'checking' ? settle() : []
  }

  /** What an `acc` leads to, worked out first and applied only by the caller's `settle`. */
  private async accepted(frame: Accepted, approver: Uint8Array | null): Promise<() => Out[]> {
    const { crypto, request } = this
    const { eph, sig } = frame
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
      const keep: Out[] =
        (this.start.kept ?? null) === null
          ? [{ kind: 'keep', accepted: { signer: frame.signer, eph, sig } }]
          : []
      // A `rev` the relay holds already is not sent again: out of turn, it would end the socket.
      const rev: Out[] =
        this.held === 'revealed'
          ? []
          : [{ kind: 'send', frame: { step: 'rev', rid: request.rid, eph: ours, pop, entryPop } }]
      return [...keep, ...rev, { kind: 'show', code: six, until: this.whole }]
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

  /** The deadline passed: the relay ends the request at the same moment, so nothing is sent. */
  due(now: number): Out[] {
    const due = this.nextDue
    if (due === null || now < due) return []
    this.stage = 'ended'
    return [{ kind: 'ended', reason: 'timeout' }]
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

/**
 * An enrolment's frames on the relay (localixd `docs/link.md`, "Enrolment"): `{"enroll":
 * {<step>: {…}}}`, text of at most 4 KiB, bytes as base64url, ids as hex. Reading is strict about
 * every field a step needs and leaves the relay free to add its own (`from`).
 */
import { base64url, unbase64url } from '../protocol/bytes.ts'
import type { Fields } from '../protocol/json.ts'
import { objectOf, parsed, wholeOf } from '../protocol/json.ts'
import { keptText } from './codec.ts'

const MAX_FRAME_BYTES = 4096

/** How a request ends (the relay's `docs/RELAY.md`, "Enrollment"). */
const REASONS = [
  'denied',
  'mismatch',
  'commitment',
  'timeout',
  'accepted',
  'limited',
  'user',
  'busy',
  'approver_gone',
  'unavailable',
  'trust_conflict',
] as const
export type Reason = (typeof REASONS)[number]

/** Where a kept request stands, as the relay's `held` says it. */
const HELD_STAGES = ['waiting', 'accepted', 'revealed'] as const
export type HeldStage = (typeof HELD_STAGES)[number]

export interface Request {
  readonly rid: Uint8Array
  readonly sign: Uint8Array
  readonly noise: Uint8Array
  readonly name: string
  readonly platform: string
  readonly commit: Uint8Array
}

export type Frame =
  | ({ readonly step: 'req' } & Request)
  | {
      readonly step: 'acc'
      readonly rid: Uint8Array
      readonly signer: string
      readonly eph: Uint8Array
      readonly sig: Uint8Array
    }
  | {
      readonly step: 'rev'
      readonly rid: Uint8Array
      readonly eph: Uint8Array
      readonly pop: Uint8Array
      readonly entryPop: Uint8Array
    }
  | { readonly step: 'done'; readonly rid: Uint8Array; readonly seq: bigint }
  | {
      readonly step: 'held'
      readonly rid: Uint8Array
      readonly stage: HeldStage
      /** Milliseconds to the deadline that now applies to the request. */
      readonly leftMs: number
    }
  | {
      readonly step: 'cancel'
      readonly rid: Uint8Array
      readonly reason: Reason
      /** With `limited`: milliseconds until a request is taken again. */
      readonly retryAfterMs?: number
    }

export function writeFrame(frame: Frame): string {
  const b = base64url
  const body =
    frame.step === 'req'
      ? {
          rid: b(frame.rid),
          signPub: b(frame.sign),
          noisePub: b(frame.noise),
          name: frame.name,
          platform: frame.platform,
          commit: b(frame.commit),
        }
      : frame.step === 'acc'
        ? { rid: b(frame.rid), signer: frame.signer, eph: b(frame.eph), sig: b(frame.sig) }
        : frame.step === 'rev'
          ? { rid: b(frame.rid), eph: b(frame.eph), pop: b(frame.pop), entryPop: b(frame.entryPop) }
          : frame.step === 'done'
            ? { rid: b(frame.rid), seq: Number(frame.seq) }
            : frame.step === 'held'
              ? { rid: b(frame.rid), stage: frame.stage, leftMs: frame.leftMs }
              : {
                  rid: b(frame.rid),
                  reason: frame.reason,
                  ...(frame.retryAfterMs === undefined ? {} : { retryAfterMs: frame.retryAfterMs }),
                }
  return JSON.stringify({ enroll: { [frame.step]: body } })
}

function bytesOf(body: Fields, key: string, size: number): Uint8Array | null {
  const text = body[key]
  const bytes = typeof text === 'string' ? unbase64url(text) : null
  return bytes?.length === size ? bytes : null
}

const isHexId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)

const textOf = (value: unknown, limit: 'name' | 'platform') =>
  typeof value === 'string' ? keptText(value, limit) : null

type StepReader = (rid: Uint8Array, body: Fields) => Frame | null

/** Each step's reader: every field it needs, of its size. */
const STEPS: Record<Frame['step'], StepReader> = {
  req: (rid, body) => {
    const [sign, noise, commit] = [
      bytesOf(body, 'signPub', 32),
      bytesOf(body, 'noisePub', 32),
      bytesOf(body, 'commit', 32),
    ]
    const [name, platform] = [textOf(body['name'], 'name'), textOf(body['platform'], 'platform')]
    if (!sign || !noise || !commit || name === null || platform === null) return null
    return { step: 'req', rid, sign, noise, name, platform, commit }
  },
  acc: (rid, body) => {
    const [eph, sig, signer] = [bytesOf(body, 'eph', 32), bytesOf(body, 'sig', 64), body['signer']]
    return eph && sig && isHexId(signer) ? { step: 'acc', rid, signer, eph, sig } : null
  },
  rev: (rid, body) => {
    const [eph, pop, entryPop] = [
      bytesOf(body, 'eph', 32),
      bytesOf(body, 'pop', 64),
      bytesOf(body, 'entryPop', 64),
    ]
    return eph && pop && entryPop ? { step: 'rev', rid, eph, pop, entryPop } : null
  },
  done: (rid, body) => {
    const seq = wholeOf(body['seq'])
    return seq === null ? null : { step: 'done', rid, seq: BigInt(seq) }
  },
  held: (rid, body) => {
    const stage = HELD_STAGES.find((one) => one === body['stage'])
    const leftMs = wholeOf(body['leftMs'])
    return stage && leftMs !== null ? { step: 'held', rid, stage, leftMs } : null
  },
  cancel: (rid, body) => {
    const reason = REASONS.find((one) => one === body['reason'])
    if (!reason) return null
    const wait = body['retryAfterMs'] === undefined ? undefined : wholeOf(body['retryAfterMs'])
    if (wait === null) return null
    return { step: 'cancel', rid, reason, ...(wait === undefined ? {} : { retryAfterMs: wait }) }
  },
}

const isStep = (step: string): step is Frame['step'] => Object.hasOwn(STEPS, step)

/** The one step of `{"enroll":{<step>:{…}}}` and its body. */
function envelope(text: string): [Frame['step'], Fields] | null {
  const steps = objectOf(objectOf(parsed(text))?.['enroll'])
  const entries = steps ? Object.entries(steps) : []
  const [only] = entries
  if (entries.length !== 1 || !only || !isStep(only[0])) return null
  const body = objectOf(only[1])
  return body ? [only[0], body] : null
}

/** A frame heard, and the device the relay says sent it, or null when it is not one. */
export function readFrame(text: string): { frame: Frame; from: string | null } | null {
  if (new TextEncoder().encode(text).length > MAX_FRAME_BYTES) return null
  const opened = envelope(text)
  const rid = opened && bytesOf(opened[1], 'rid', 16)
  const frame = opened && rid ? STEPS[opened[0]](rid, opened[1]) : null
  const from = opened?.[1]['from']
  if (!frame || (from !== undefined && !isHexId(from))) return null
  return { frame, from: isHexId(from) ? from : null }
}

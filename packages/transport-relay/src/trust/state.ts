/**
 * The state a trust log's entries give, entry by entry (localixd `docs/trust.md`, "Rules"). An
 * entry is taken only as the next of the same log (`seq` one more, `prev` the head) and signed
 * by a device of the log, or by an unused enrolment key for the one device it adds. A device
 * added proves it holds its key; the last device is never removed; at most 64 devices, 16
 * unused enrolment keys and 4096 entries. A device removed is out at once: nothing it signs is
 * taken, and no stream to or from it is trusted.
 */
import type { Crypto } from '../crypto/port.ts'
import { unhex } from '../protocol/bytes.ts'
import type { Body, DeviceRecord, Entry } from './entry.ts'
import type { ByKind } from './entry.ts'
import { byKind, genesisRecord, keyId, recordPopMessage } from './entry.ts'

const MAX_DEVICES = 64
const MAX_ENROLL_KEYS = 16
const MAX_ENTRIES = 4096n
const ZERO_HASH = '0'.repeat(64)

/** Why an entry was refused, in the daemon's words. */
export type Refusal =
  | 'other_log'
  | 'seq'
  | 'prev'
  | 'signer'
  | 'signature'
  | 'pop'
  | 'exists'
  | 'unknown'
  | 'last_device'
  | 'full'

export class Refused extends Error {
  constructor(readonly refusal: Refusal) {
    super(`an entry refused: ${refusal}`)
  }
}

export interface Device {
  readonly record: DeviceRecord
  readonly addedSeq: bigint
  readonly addedBy: string
}

export interface Enrolment {
  readonly key: Uint8Array
  readonly expiresAt: bigint
  readonly label: string
  readonly addedSeq: bigint
  readonly consumedBy: string | null
}

/** A log's state after some entries: never changed, each entry makes the next. */
export interface State {
  readonly log: string
  readonly seq: bigint
  readonly head: string
  readonly devices: ReadonlyMap<string, Device>
  readonly enrolments: ReadonlyMap<string, Enrolment>
  readonly removed: ReadonlySet<string>
}

const refuse = (refusal: Refusal): never => {
  throw new Refused(refusal)
}

async function popHolds(crypto: Crypto, log: string, record: DeviceRecord): Promise<boolean> {
  const message = recordPopMessage(unhex(log) ?? new Uint8Array(), record)
  return crypto.verify(record.sign, message, record.pop)
}

async function genesis(crypto: Crypto, entry: Entry): Promise<State> {
  const record = genesisRecord(entry.body)
  if (record === null || entry.seq !== 1n) return refuse('seq')
  if (entry.prev !== ZERO_HASH) return refuse('prev')
  const id = await keyId(crypto, record.sign)
  if (entry.signer !== id || !(await popHolds(crypto, entry.log, record))) return refuse('pop')
  if (!(await crypto.verify(record.sign, entry.signed, entry.signature))) return refuse('signature')
  return {
    log: entry.log,
    seq: 1n,
    head: entry.hash,
    devices: new Map([[id, { record, addedSeq: 1n, addedBy: id }]]),
    enrolments: new Map(),
    removed: new Set(),
  }
}

function signingKey(state: State, signer: string, body: Body): Uint8Array {
  const device = state.devices.get(signer)
  if (device) return device.record.sign
  // An unused enrolment key signs one thing: the device it adds.
  const enrolment = state.enrolments.get(signer)
  const adds = byKind(CHANGES, body).addsDevice
  if (adds && enrolment && enrolment.consumedBy === null) return enrolment.key
  return refuse('signer')
}

/** An entry's change being made: the state before it and the maps it changes. */
interface Draft {
  readonly crypto: Crypto
  readonly before: State
  readonly signer: string
  readonly devices: Map<string, Device>
  readonly enrolments: Map<string, Enrolment>
  readonly removed: Set<string>
}

async function add(draft: Draft, record: DeviceRecord) {
  const { crypto, before, signer } = draft
  const id = await keyId(crypto, record.sign)
  if (draft.devices.has(id)) refuse('exists')
  if (draft.devices.size >= MAX_DEVICES) refuse('full')
  if (!(await popHolds(crypto, before.log, record))) refuse('pop')
  const enrolment = draft.enrolments.get(signer)
  if (enrolment) draft.enrolments.set(signer, { ...enrolment, consumedBy: id })
  draft.removed.delete(id)
  draft.devices.set(id, { record, addedSeq: before.seq + 1n, addedBy: signer })
}

function remove(draft: Draft, id: string) {
  if (draft.devices.has(id)) {
    if (draft.devices.size === 1) refuse('last_device')
    draft.devices.delete(id)
    draft.removed.add(id)
    return
  }
  const enrolment = draft.enrolments.get(id)
  if (!enrolment || enrolment.consumedBy !== null) refuse('unknown')
  draft.enrolments.delete(id)
}

async function enroll(draft: Draft, body: Extract<Body, { kind: 'enroll_key' }>) {
  const id = await keyId(draft.crypto, body.key)
  if (draft.devices.has(id) || draft.enrolments.has(id)) refuse('exists')
  const unused = [...draft.enrolments.values()].filter((one) => one.consumedBy === null)
  if (unused.length >= MAX_ENROLL_KEYS) refuse('full')
  const { key, expiresAt, label } = body
  draft.enrolments.set(id, {
    key,
    expiresAt,
    label,
    addedSeq: draft.before.seq + 1n,
    consumedBy: null,
  })
}

function rename(draft: Draft, id: string, name: string) {
  const device = draft.devices.get(id) ?? refuse('unknown')
  draft.devices.set(id, { ...device, record: { ...device.record, name } })
}

/** What each kind does to the state after the first entry, and whether it adds a device. */
interface Change {
  readonly addsDevice: boolean
  readonly apply: (draft: Draft) => Promise<void> | void
}

const CHANGES: ByKind<Change> = {
  genesis: () => ({ addsDevice: false, apply: () => refuse('seq') }),
  add_device: (body) => ({ addsDevice: true, apply: (draft) => add(draft, body.record) }),
  remove: (body) => ({ addsDevice: false, apply: (draft) => remove(draft, body.id) }),
  rename: (body) => ({ addsDevice: false, apply: (draft) => rename(draft, body.id, body.name) }),
  enroll_key: (body) => ({ addsDevice: false, apply: (draft) => enroll(draft, body) }),
}

/** The state after `entry`: the first entry when there is no state yet. Throws `Refused`. */
export async function apply(crypto: Crypto, state: State | null, entry: Entry): Promise<State> {
  if (state === null) return genesis(crypto, entry)
  if (entry.log !== state.log) return refuse('other_log')
  if (entry.seq !== state.seq + 1n) return refuse('seq')
  if (entry.seq > MAX_ENTRIES) return refuse('full')
  if (entry.prev !== state.head) return refuse('prev')
  const signer = signingKey(state, entry.signer, entry.body)
  if (!(await crypto.verify(signer, entry.signed, entry.signature))) return refuse('signature')
  const draft: Draft = {
    crypto,
    before: state,
    signer: entry.signer,
    devices: new Map(state.devices),
    enrolments: new Map(state.enrolments),
    removed: new Set(state.removed),
  }
  await byKind(CHANGES, entry.body).apply(draft)
  const { devices, enrolments, removed } = draft
  return { log: state.log, seq: entry.seq, head: entry.hash, devices, enrolments, removed }
}

/** The device whose Noise key is `noise`, if the log holds one. */
export function deviceByNoise(state: State, noise: Uint8Array): Device | null {
  const wanted = noise.join(',')
  return (
    [...state.devices.values()].find((device) => device.record.noise.join(',') === wanted) ?? null
  )
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, at) => byte === b[at])

/** Whether the log holds a device with both these keys: a page is a member only so. */
export function holdsKeys(state: State, sign: Uint8Array, noise: Uint8Array): boolean {
  return [...state.devices.values()].some(
    ({ record }) => same(record.sign, sign) && same(record.noise, noise),
  )
}

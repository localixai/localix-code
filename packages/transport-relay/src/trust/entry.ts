/**
 * A log entry (localixd `docs/trust.md`, "Entries"): its unsigned form
 * `U = "localix-trust/1\0" || logId || seq || prev || kind || signer || field(body)`, the signed
 * entry `E = U || Ed25519(signer, U)` and its hash, `SHA-256(E)`. Reading is strict: an unknown
 * kind, a short field, a byte left over or more than 1 KiB is refused. A device's record carries
 * its proof of possession over `"localix-trust/1 pop\0" || logId || sign || noise || name ||
 * platform`, so no one adds a key they do not hold.
 */
import type { Crypto } from '../crypto/port.ts'
import { concat, hex, unhex, utf8 } from '../protocol/bytes.ts'
import { Reader, Writer } from './codec.ts'

const MAGIC = utf8('localix-trust/1\0')
const POP_CONTEXT = utf8('localix-trust/1 pop\0')
const MAX_ENTRY_BYTES = 1024

/** A device's record: its signing key, its Noise key, its name and platform, its proof. */
export interface DeviceRecord {
  readonly sign: Uint8Array
  readonly noise: Uint8Array
  readonly name: string
  readonly platform: string
  readonly pop: Uint8Array
}

export type Body =
  | { readonly kind: 'genesis'; readonly record: DeviceRecord }
  | { readonly kind: 'add_device'; readonly record: DeviceRecord }
  | { readonly kind: 'remove'; readonly id: string }
  | { readonly kind: 'rename'; readonly id: string; readonly name: string }
  | {
      readonly kind: 'enroll_key'
      readonly key: Uint8Array
      readonly expiresAt: bigint
      readonly label: string
    }

const KINDS = ['genesis', 'add_device', 'remove', 'rename', 'enroll_key'] as const

export interface Entry {
  /** The log's id, hex. */
  readonly log: string
  readonly seq: bigint
  /** The hash of the entry before, hex; 32 zero bytes before the first. */
  readonly prev: string
  /** The key id of the signer, hex. */
  readonly signer: string
  readonly body: Body
  /** `U`, the bytes signed. */
  readonly signed: Uint8Array
  readonly signature: Uint8Array
  /** `E`, the entry as the relay keeps it. */
  readonly bytes: Uint8Array
  /** `SHA-256(E)`, hex. */
  readonly hash: string
}

/** A key's id: the first 16 bytes of its SHA-256, hex. */
export async function keyId(crypto: Crypto, publicKey: Uint8Array): Promise<string> {
  return hex((await crypto.sha256(publicKey)).subarray(0, 16))
}

export function recordPopMessage(log: Uint8Array, record: Omit<DeviceRecord, 'pop'>): Uint8Array {
  return new Writer()
    .raw(POP_CONTEXT)
    .raw(log)
    .raw(record.sign)
    .raw(record.noise)
    .text(record.name)
    .text(record.platform)
    .finish()
}

function readRecord(input: Reader): DeviceRecord | null {
  const sign = input.take(32)
  const noise = input.take(32)
  const name = input.text('name')
  const platform = input.text('platform')
  const pop = input.take(64)
  if (!sign || !noise || name === null || platform === null || !pop) return null
  return { sign, noise, name, platform, pop }
}

/** Each kind's body reader, by its byte. */
const BODIES: Record<number, (input: Reader) => Body | null> = {
  1: (input) => {
    const record = readRecord(input)
    return record && { kind: 'genesis', record }
  },
  2: (input) => {
    const record = readRecord(input)
    return record && { kind: 'add_device', record }
  },
  3: (input) => {
    const id = input.take(16)
    return id && { kind: 'remove', id: hex(id) }
  },
  4: (input) => {
    const [id, name] = [input.take(16), input.text('name')]
    return id && name !== null ? { kind: 'rename', id: hex(id), name } : null
  },
  5: (input) => {
    const [key, expiresAt, label] = [input.take(32), input.number(), input.text('label')]
    return key && expiresAt !== null && label !== null
      ? { kind: 'enroll_key', key, expiresAt, label }
      : null
  },
}

function readBody(kind: number, bytes: Uint8Array): Body | null {
  const input = new Reader(bytes)
  const body = BODIES[kind]?.(input) ?? null
  return body !== null && input.done ? body : null
}

/** The bytes of an id or a hash this module wrote as hex. */
const fromHex = (text: string): Uint8Array => unhex(text) ?? new Uint8Array()

/** One function per kind of body: a strategy table over the union, matched in full. */
export type ByKind<T> = { readonly [K in Body['kind']]: (body: Extract<Body, { kind: K }>) => T }

/** `table`'s function for `body`'s kind, applied to it. */
export function byKind<T>(table: ByKind<T>, body: Body): T {
  const of = table[body.kind] as (body: Body) => T
  return of(body)
}

const writeRecord = ({ record }: { record: DeviceRecord }) =>
  new Writer()
    .raw(record.sign)
    .raw(record.noise)
    .text(record.name)
    .text(record.platform)
    .raw(record.pop)

const BODY_BYTES: ByKind<Writer> = {
  genesis: writeRecord,
  add_device: writeRecord,
  remove: (body) => new Writer().raw(fromHex(body.id)),
  rename: (body) => new Writer().raw(fromHex(body.id)).text(body.name),
  enroll_key: (body) => new Writer().raw(body.key).number(body.expiresAt).text(body.label),
}

const bodyBytes = (body: Body): Uint8Array => byKind(BODY_BYTES, body).finish()

/** The genesis record a body carries, or null for any other kind. */
export const genesisRecord = (body: Body): DeviceRecord | null =>
  byKind<DeviceRecord | null>(
    {
      genesis: (one) => one.record,
      add_device: () => null,
      remove: () => null,
      rename: () => null,
      enroll_key: () => null,
    },
    body,
  )

/** `U` of an entry's fields. */
export function unsignedBytes(
  fields: Pick<Entry, 'log' | 'seq' | 'prev' | 'signer' | 'body'>,
): Uint8Array {
  return new Writer()
    .raw(MAGIC)
    .raw(fromHex(fields.log))
    .number(fields.seq)
    .raw(fromHex(fields.prev))
    .byte(KINDS.indexOf(fields.body.kind) + 1)
    .raw(fromHex(fields.signer))
    .field(bodyBytes(fields.body))
    .finish()
}

/** An entry read from its bytes, or null when they are not exactly one. */
export async function parseEntry(crypto: Crypto, bytes: Uint8Array): Promise<Entry | null> {
  if (bytes.length > MAX_ENTRY_BYTES) return null
  const input = new Reader(bytes)
  const magic = input.take(16)
  const log = input.take(16)
  const seq = input.number()
  const prev = input.take(32)
  const kind = input.byte()
  const signer = input.take(16)
  const field = input.field()
  const signature = input.take(64)
  if (!magic || hex(magic) !== hex(MAGIC) || !log || seq === null || !prev || kind === null)
    return null
  if (!signer || !field || !signature || !input.done) return null
  const body = readBody(kind, field)
  if (body === null) return null
  const signed = bytes.slice(0, bytes.length - 64)
  const hash = hex(await crypto.sha256(bytes))
  return {
    log: hex(log),
    seq,
    prev: hex(prev),
    signer: hex(signer),
    body,
    signed,
    signature,
    bytes: concat(bytes),
    hash,
  }
}

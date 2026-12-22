/**
 * Signed log entries made in a test, from seeded keys: the page itself never writes the log
 * (the relay refuses its `POST /v1/log`), so this is the tests' alone. A device is its seeded
 * Ed25519 and X25519 keys with a name; an entry is its fields signed by a given key.
 */
import { webCrypto as engine } from '../../src/browser/webcrypto.ts'
import type { SigningKey } from '../../src/crypto/port.ts'
import { concat, unhex } from '../../src/protocol/bytes.ts'
import { deviceId } from '../../src/protocol/identity.ts'
import type { Body, DeviceRecord, Entry } from '../../src/trust/entry.ts'
import { parseEntry, recordPopMessage, unsignedBytes } from '../../src/trust/entry.ts'
import type { Log } from '../../src/trust/log.ts'
import { seed, seededAgreementKey, seededSigningKey } from './seeded.ts'

const LOG = '0a'.repeat(16)
export const ZERO = '0'.repeat(64)

export interface Device {
  readonly key: SigningKey
  readonly id: string
  readonly record: DeviceRecord
}

export async function device(
  signSeed: string,
  noiseSeed: string,
  name: string,
  log = LOG,
): Promise<Device> {
  const key = await seededSigningKey(seed(signSeed))
  const noise = (await seededAgreementKey(seed(noiseSeed))).public
  const fields = { sign: key.public, noise, name, platform: 'linux' }
  const pop = await engine.sign(key, recordPopMessage(unhex(log) ?? new Uint8Array(), fields))
  return { key, id: await deviceId(engine, key.public), record: { ...fields, pop } }
}

export interface Fields {
  readonly log?: string
  readonly seq: bigint
  readonly prev: string
  readonly signer: string
  readonly body: Body
}

export async function signed(key: SigningKey, fields: Fields): Promise<Entry> {
  const unsigned = unsignedBytes({ log: LOG, ...fields })
  const entry = await parseEntry(engine, concat(unsigned, await engine.sign(key, unsigned)))
  if (entry === null) throw new Error('a forged entry did not read')
  return entry
}

/** The next entry of `log`, with `body`, signed by `key` as `signer`. */
export const next = (log: Log, key: SigningKey, signer: string, body: Body): Promise<Entry> =>
  signed(key, { seq: log.seq + 1n, prev: log.head.head, signer, body })

export const genesisOf = (a: Device): Promise<Entry> =>
  signed(a.key, { seq: 1n, prev: ZERO, signer: a.id, body: { kind: 'genesis', record: a.record } })

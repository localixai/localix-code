/**
 * The daemon's trust vectors (`localixd/crates/trust/tests/fixtures/vectors.json`, read from
 * there) against a `Crypto`: both chains read, written again and hashed byte for byte, and
 * replayed to the state the contract says; the short code's commitment, transcript, code and the
 * newcomer's proof. One runner for Bun and every browser engine; each group lists what failed.
 */
import vectors from '../../../../localixd/crates/trust/tests/fixtures/vectors.json' with { type: 'json' }

import type { Crypto } from '../../src/crypto/port.ts'
import { hex, unhex } from '../../src/protocol/bytes.ts'
import { deviceId } from '../../src/protocol/identity.ts'
import { parseEntry, unsignedBytes } from '../../src/trust/entry.ts'
import type { Entry } from '../../src/trust/entry.ts'
import { Log } from '../../src/trust/log.ts'
import {
  accMessage,
  code,
  commitment,
  sasPopMessage,
  shownCode,
  transcriptHash,
} from '../../src/trust/sas.ts'
import { seed, seededAgreementKey, seededSigningKey } from './seeded.ts'

const bytes = (text: string): Uint8Array => unhex(text) ?? new Uint8Array()

async function chains(engine: Crypto): Promise<{ first: Entry[]; second: Entry[]; out: string[] }> {
  const out: string[] = []
  const read: Entry[] = []
  for (const one of vectors.entries) {
    const entry = await parseEntry(engine, bytes(one.E))
    if (entry === null) {
      out.push(`${one.name}: not read`)
      continue
    }
    if (hex(unsignedBytes(entry)) !== one.U) out.push(`${one.name}: U written again differs`)
    if (entry.hash !== one.hash) out.push(`${one.name}: hash ${entry.hash}`)
    read.push(entry)
  }
  const first = read.filter((_, at) => vectors.entries[at]?.chain === 'first')
  const second = [
    read[0],
    ...read.filter((_, at) => vectors.entries[at]?.chain === 'second'),
  ].filter((entry): entry is Entry => entry !== undefined)
  return { first, second, out }
}

async function checkEntries(engine: Crypto): Promise<string[]> {
  const { first, second, out } = await chains(engine)
  const a = await seededSigningKey(seed(vectors.keys.A.signSeed))
  const b = await seededSigningKey(seed(vectors.keys.B.signSeed))
  const [idA, idB] = [await deviceId(engine, a.public), await deviceId(engine, b.public)]
  const one = await Log.of(engine, first)
  const state = one.state
  if (!state || state.seq !== 4n || state.devices.size !== 1 || !state.devices.has(idA))
    out.push('first chain: devices')
  if (!state?.removed.has(idB)) out.push('first chain: B not removed')
  const two = (await Log.of(engine, second)).state
  const enrolKey = await seededSigningKey(seed(vectors.keys.enrollKey.seed))
  const enrolment = two?.enrolments.get(await deviceId(engine, enrolKey.public))
  if (two?.devices.get(idB)?.addedBy !== (await deviceId(engine, enrolKey.public)))
    out.push('second chain: B added by')
  if (enrolment?.consumedBy !== idB) out.push('second chain: key not consumed by B')
  return out
}

async function checkSas(engine: Crypto): Promise<string[]> {
  const sas = vectors.sas
  const out: string[] = []
  const newcomer = await seededSigningKey(seed(vectors.keys.B.signSeed))
  const noise = await seededAgreementKey(seed(vectors.keys.B.noiseSeed))
  const approver = await seededSigningKey(seed(vectors.keys.A.signSeed))
  const eN = await seededAgreementKey(seed(sas.eNSeed))
  const eA = await seededAgreementKey(seed(sas.eASeed))
  if (hex(eN.public) !== sas.eN || hex(eA.public) !== sas.eA) out.push('ephemeral keys')
  const rid = bytes(sas.rid)
  const commit = await commitment(engine, rid, newcomer.public, eN.public)
  if (hex(commit) !== sas.commit) out.push(`commit ${hex(commit)}`)
  const accSig = await engine.sign(approver, accMessage(rid, commit, eA.public))
  if (
    !(await engine.verify(approver.public, accMessage(rid, commit, eA.public), bytes(sas.accSig)))
  ) {
    out.push('the recorded acc signature does not verify')
  }
  if (!(await engine.verify(approver.public, accMessage(rid, commit, eA.public), accSig)))
    out.push('acc signature')
  const { name, platform } = vectors.keys.B
  const transcript = await transcriptHash(engine, {
    rid,
    sign: newcomer.public,
    noise: noise.public,
    approver: approver.public,
    commit,
    newcomerEphemeral: eN.public,
    approverEphemeral: eA.public,
    name,
    platform,
  })
  if (hex(transcript) !== sas.T) out.push(`T ${hex(transcript)}`)
  const shared = await engine.agree(eN, eA.public)
  const six = await code(engine, shared, transcript)
  if (String(six).padStart(6, '0') !== sas.code) out.push(`code ${shownCode(six)}`)
  if (!(await engine.verify(newcomer.public, sasPopMessage(transcript), bytes(sas.pop))))
    out.push('pop')
  return out
}

export async function runTrustVectors(engine: Crypto): Promise<Record<string, string[]>> {
  const results: Record<string, string[]> = {}
  for (const [name, group] of Object.entries({ entries: checkEntries, sas: checkSas })) {
    results[name] = await group(engine).catch((error: unknown) => [`threw ${String(error)}`])
  }
  return results
}

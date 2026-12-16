/**
 * A request kept by the relay, as the page's newcomer takes it (the relay's `docs/RELAY.md`,
 * "Enrollment"): `held` says where the request stands and the deadline that now applies; the
 * approver's `acc` is kept before the reveal goes; a page that comes back with its kept `acc` is
 * bound to it, never another approver or key, and does not send a `rev` the relay holds; the
 * relay's reasons and its wait come through; and the page's own deadline sends nothing.
 */
import vectors from '../../../localixd/crates/trust/tests/fixtures/vectors.json' with { type: 'json' }
import { expect, test } from 'bun:test'

import { webCrypto as engine } from '../src/browser/webcrypto.ts'
import { live } from '../src/browser/requests.ts'
import type { KeptRequest } from '../src/browser/requests.ts'
import { unhex } from '../src/protocol/bytes.ts'
import { readFrame, writeFrame } from '../src/trust/frames.ts'
import type { Frame } from '../src/trust/frames.ts'
import type { Accepted, Out } from '../src/trust/newcomer.ts'
import { Newcomer, WHOLE_MS } from '../src/trust/newcomer.ts'
import { accMessage } from '../src/trust/sas.ts'
import { seed, seededAgreementKey, seededSigningKey } from './support/seeded.ts'

const { sas, keys } = vectors
const rid = unhex(sas.rid) ?? new Uint8Array()

async function started(kept: Accepted | null = null) {
  const key = await seededSigningKey(seed(keys.B.signSeed))
  const noise = (await seededAgreementKey(seed(keys.B.noiseSeed))).public
  const ephemeral = await seededAgreementKey(seed(sas.eNSeed))
  const page = { key, noise, name: keys.B.name, platform: keys.B.platform }
  return Newcomer.start(engine, { now: 0, rid, device: page, log: keys.logId, ephemeral, kept })
}

/** The approver's `acc` for `req`, signed by the vectors' A (or `eph` another key). */
async function accOf(req: Out, eSeed = sas.eASeed) {
  if (req.kind !== 'send' || req.frame.step !== 'req') throw new Error('not a req')
  const approver = await seededSigningKey(seed(keys.A.signSeed))
  const eA = await seededAgreementKey(seed(eSeed))
  const sig = await engine.sign(approver, accMessage(rid, req.frame.commit, eA.public))
  const frame: Frame = { step: 'acc', rid, signer: '00'.repeat(16), eph: eA.public, sig }
  return {
    frame,
    approver: approver.public,
    accepted: { signer: frame.signer, eph: eA.public, sig },
  }
}

const kinds = (outs: readonly Out[]) =>
  outs.map((out) => (out.kind === 'send' ? `send:${out.frame.step}` : out.kind))

const held = (stage: 'waiting' | 'accepted' | 'revealed', leftMs: number): Frame => ({
  step: 'held',
  rid,
  stage,
  leftMs,
})

test('held is read and written, and sets the deadline that now applies', async () => {
  const text = writeFrame(held('accepted', 42_000))
  expect(readFrame(text)?.frame).toEqual(held('accepted', 42_000))
  expect(readFrame(text.replace('accepted', 'lost'))).toBeNull()
  const [newcomer] = await started()
  expect(await newcomer.heard(1000, held('waiting', 90_000), null)).toEqual([
    { kind: 'until', at: 91_000 },
  ])
  expect(newcomer.nextDue).toBe(91_000)
})

test('a first acc is kept before the reveal goes, and the code says how long it holds', async () => {
  const [newcomer, first] = await started()
  await newcomer.heard(0, held('waiting', 200_000), null)
  const { frame, approver, accepted } = await accOf(first)
  const outs = await newcomer.heard(10, frame, approver)
  expect(kinds(outs)).toEqual(['keep', 'send:rev', 'show'])
  expect(outs[0]).toEqual({ kind: 'keep', accepted })
  expect(outs[2]).toMatchObject({ kind: 'show', until: 200_000 })
})

test('asked again with its kept acc, the page takes that one alone and reveals as before', async () => {
  const [, first] = await started()
  const mine = await accOf(first)
  const [newcomer] = await started(mine.accepted)
  await newcomer.heard(0, held('accepted', 30_000), null)
  const other = await accOf(first, sas.eNSeed)
  expect(await newcomer.heard(1, other.frame, other.approver)).toEqual([])
  expect(kinds(await newcomer.heard(2, mine.frame, mine.approver))).toEqual(['send:rev', 'show'])
})

test('a request the relay holds revealed shows its code again and sends no second rev', async () => {
  const [, first] = await started()
  const mine = await accOf(first)
  const [newcomer] = await started(mine.accepted)
  await newcomer.heard(0, held('revealed', 30_000), null)
  expect(kinds(await newcomer.heard(1, mine.frame, mine.approver))).toEqual(['show'])
})

test('revealed with no acc kept cannot be finished: the page gives it up', async () => {
  const [newcomer, first] = await started()
  await newcomer.heard(0, held('revealed', 30_000), null)
  const { frame, approver } = await accOf(first)
  const outs = await newcomer.heard(1, frame, approver)
  expect(outs).toContainEqual({ kind: 'ended', reason: 'user' })
  expect(kinds(outs)).toEqual(['send:cancel', 'ended'])
})

test('the relay’s reasons come through, limited with its wait', async () => {
  for (const reason of ['approver_gone', 'unavailable', 'busy', 'trust_conflict'] as const) {
    const text = writeFrame({ step: 'cancel', rid, reason })
    expect(readFrame(text)?.frame).toEqual({ step: 'cancel', rid, reason })
  }
  const limited = writeFrame({ step: 'cancel', rid, reason: 'limited', retryAfterMs: 60_000 })
  const read = readFrame(limited)?.frame
  expect(read).toEqual({ step: 'cancel', rid, reason: 'limited', retryAfterMs: 60_000 })
  expect(readFrame(limited.replace('60000', '"soon"'))).toBeNull()
  const [newcomer] = await started()
  if (read === undefined) throw new Error('unread')
  expect(await newcomer.heard(1, read, null)).toEqual([
    { kind: 'ended', reason: 'limited', retryAfterMs: 60_000 },
  ])
})

test('the page’s own deadline ends it and sends nothing: the relay ends it at the same moment', async () => {
  const [newcomer] = await started()
  expect(newcomer.due(WHOLE_MS)).toEqual([{ kind: 'ended', reason: 'timeout' }])
})

test('a kept request is asked again only for the same keys and before its deadline', async () => {
  const kept = { generation: 2, until: 1000 } as unknown as KeptRequest
  expect(live(kept, 2, 999)).toBe(true)
  expect(live(kept, 2, 1000)).toBe(false)
  expect(live(kept, 3, 999)).toBe(false)
})

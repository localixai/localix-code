/**
 * The page's newcomer against an approver made of the daemon's vectors' keys: it shows the
 * recorded code, ends with `commitment` on an `acc` the log's key did not sign, with `timeout` at
 * each step's and the whole's deadline, with `user` when the person gives up, and joins when its
 * own record reaches the log, never by another key under its name.
 */
import vectors from '../../../localixd/crates/trust/tests/fixtures/vectors.json' with { type: 'json' }
import { expect, test } from 'bun:test'

import { webCrypto as engine } from '../src/browser/webcrypto.ts'
import { unhex } from '../src/protocol/bytes.ts'
import { readFrame, writeFrame } from '../src/trust/frames.ts'
import type { Frame } from '../src/trust/frames.ts'
import { Log } from '../src/trust/log.ts'
import { Newcomer, STEP_MS, WHOLE_MS } from '../src/trust/newcomer.ts'
import type { Out } from '../src/trust/newcomer.ts'
import type { State } from '../src/trust/state.ts'
import { accMessage, shownCode } from '../src/trust/sas.ts'
import { device, genesisOf, next } from './support/forge.ts'
import { seed, seededAgreementKey, seededSigningKey } from './support/seeded.ts'

const { sas, keys } = vectors
const rid = unhex(sas.rid) ?? new Uint8Array()
const LOG = keys.logId

async function started(now = 0) {
  const key = await seededSigningKey(seed(keys.B.signSeed))
  const noise = (await seededAgreementKey(seed(keys.B.noiseSeed))).public
  const ephemeral = await seededAgreementKey(seed(sas.eNSeed))
  const page = { key, noise, name: keys.B.name, platform: keys.B.platform }
  return Newcomer.start(engine, { now, rid, device: page, log: LOG, ephemeral })
}

async function acc(
  req: Frame,
  signer = seed(keys.A.signSeed),
): Promise<{ frame: Frame; approver: Uint8Array }> {
  if (req.step !== 'req') throw new Error('not a req')
  const approver = await seededSigningKey(seed(keys.A.signSeed))
  const eA = await seededAgreementKey(seed(sas.eASeed))
  const by = await seededSigningKey(signer)
  const sig = await engine.sign(by, accMessage(rid, req.commit, eA.public))
  return {
    frame: { step: 'acc', rid, signer: '00'.repeat(16), eph: eA.public, sig },
    approver: approver.public,
  }
}

function stateOf(log: Log): State {
  if (!log.state) throw new Error('an empty log')
  return log.state
}

const sent = (out: Out[]) => out.flatMap((one) => (one.kind === 'send' ? [one.frame.step] : []))

test('the page shows the recorded code and reveals only after a signed acc', async () => {
  const [newcomer, first] = await started()
  if (first.kind !== 'send') throw new Error('no req')
  expect(writeFrame(first.frame)).toContain('"req"')
  const { frame, approver } = await acc(first.frame)
  const out = await newcomer.heard(1000, frame, approver)
  expect(sent(out)).toEqual(['rev'])
  const shown = out.find((one) => one.kind === 'show')
  expect(shown && shown.kind === 'show' && shownCode(shown.code)).toBe(
    `${sas.code.slice(0, 3)} ${sas.code.slice(3)}`,
  )
})

test('an acc not signed by the key the log holds ends it with commitment', async () => {
  const [newcomer, first] = await started()
  if (first.kind !== 'send') throw new Error('no req')
  const { frame, approver } = await acc(first.frame, seed('09'))
  const out = await newcomer.heard(1000, frame, approver)
  expect(out).toContainEqual({ kind: 'ended', reason: 'commitment' })
  expect(sent(out)).toEqual(['cancel'])
  expect(newcomer.ended).toBe(true)
  const none = await acc(first.frame)
  expect(await newcomer.heard(1000, none.frame, none.approver)).toEqual([])
})

test('the whole enrolment and each step after done have a deadline; the person may give up', async () => {
  const [whole] = await started(0)
  expect(whole.nextDue).toBe(WHOLE_MS)
  expect(whole.due(WHOLE_MS - 1)).toEqual([])
  expect(whole.due(WHOLE_MS)).toContainEqual({ kind: 'ended', reason: 'timeout' })
  const [stepped] = await started(0)
  await stepped.heard(10, { step: 'done', rid, seq: 2n }, null)
  expect(stepped.nextDue).toBe(10 + STEP_MS)
  expect(stepped.due(10 + STEP_MS)).toContainEqual({ kind: 'ended', reason: 'timeout' })
  const [given] = await started(0)
  expect(given.cancel()).toContainEqual({ kind: 'ended', reason: 'user' })
  expect(given.cancel()).toEqual([])
  expect(given.nextDue).toBeNull()
})

test('a frame for another request changes nothing; a cancel from the other side ends it', async () => {
  const [newcomer] = await started()
  expect(
    await newcomer.heard(1, { step: 'cancel', rid: new Uint8Array(16), reason: 'denied' }, null),
  ).toEqual([])
  expect(await newcomer.heard(1, { step: 'cancel', rid, reason: 'mismatch' }, null)).toEqual([
    { kind: 'ended', reason: 'mismatch' },
  ])
})

test('the page joins when its record is in the log, not when another key takes its name', async () => {
  const [newcomer] = await started()
  const a = await device(keys.A.signSeed, keys.A.noiseSeed, 'mac', LOG)
  const thief = await device('07', '17', keys.B.name, LOG)
  const one = await Log.of(engine, [await genesisOf(a)])
  const stolen = await one.append(
    engine,
    await next(one, a.key, a.id, { kind: 'add_device', record: thief.record }),
  )
  expect(newcomer.logGrew(stateOf(stolen))).toEqual([])
  expect(newcomer.ended).toBe(false)
  const b = await device(keys.B.signSeed, keys.B.noiseSeed, keys.B.name, LOG)
  const joined = await stolen.append(
    engine,
    await next(stolen, a.key, a.id, {
      kind: 'add_device',
      record: { ...b.record, platform: 'linux' },
    }),
  )
  expect(newcomer.logGrew(stateOf(joined))).toEqual([{ kind: 'joined' }])
  expect(newcomer.ended).toBe(true)
  expect(newcomer.logGrew(stateOf(joined))).toEqual([])
})

test('frames go there and back, and the relay may add only a well-formed from', async () => {
  const [, first] = await started()
  if (first.kind !== 'send') throw new Error('no req')
  const text = writeFrame(first.frame)
  expect(readFrame(text)?.frame).toEqual(first.frame)
  const withFrom = JSON.parse(text) as { enroll: { req: Record<string, unknown> } }
  withFrom.enroll.req['from'] = 'ab'.repeat(16)
  expect(readFrame(JSON.stringify(withFrom))?.from).toBe('ab'.repeat(16))
  withFrom.enroll.req['from'] = 'nope'
  expect(readFrame(JSON.stringify(withFrom))).toBeNull()
  expect(readFrame('{"enroll":{"req":{},"acc":{}}}')).toBeNull()
  expect(readFrame(`{"enroll":{"cancel":{"rid":"${'A'.repeat(22)}","reason":"bored"}}}`)).toBeNull()
  expect(readFrame('x'.repeat(5000))).toBeNull()
})

test('a cancel or a second acc during the check: the late result changes nothing', async () => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>()
  const slow = {
    ...engine,
    verify: async (...args: Parameters<typeof engine.verify>) => (
      await held,
      engine.verify(...args)
    ),
  }
  const key = await seededSigningKey(seed(keys.B.signSeed))
  const noise = (await seededAgreementKey(seed(keys.B.noiseSeed))).public
  const ephemeral = await seededAgreementKey(seed(sas.eNSeed))
  const page = { key, noise, name: keys.B.name, platform: keys.B.platform }
  const [newcomer, first] = await Newcomer.start(slow, {
    now: 0,
    rid,
    device: page,
    log: LOG,
    ephemeral,
  })
  if (first.kind !== 'send') throw new Error('no req')
  const { frame, approver } = await acc(first.frame)
  const checking = newcomer.heard(1, frame, approver)
  expect(await newcomer.heard(2, frame, approver)).toEqual([])
  expect(newcomer.cancel()).toContainEqual({ kind: 'ended', reason: 'user' })
  release()
  expect(await checking).toEqual([])
  expect(newcomer.ended).toBe(true)
  expect(newcomer.nextDue).toBeNull()
})

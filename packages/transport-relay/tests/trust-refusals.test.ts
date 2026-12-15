/**
 * Every entry the daemon refuses, the page refuses for the same reason (localixd
 * `crates/trust/tests/refusals.rs`), and a relay's page cannot roll the log back, fork it or
 * swap it for another; a removed device's word is out at once.
 */
import { expect, test } from 'bun:test'

import { webCrypto as engine } from '../src/browser/webcrypto.ts'
import { strictForm } from '../src/crypto/strict.ts'
import { concat } from '../src/protocol/bytes.ts'
import type { Entry } from '../src/trust/entry.ts'
import { keyId, parseEntry } from '../src/trust/entry.ts'
import { Conflict, Log } from '../src/trust/log.ts'
import { device, genesisOf, next, signed, ZERO } from './support/forge.ts'
import { seed, seededSigningKey } from './support/seeded.ts'

const a = await device('01', '11', 'mac')
const b = await device('02', '12', 'vps')
const genesis = await genesisOf(a)
const started = await Log.of(engine, [genesis])

async function why(log: Log, entry: Entry | Promise<Entry>): Promise<string> {
  return log.append(engine, await entry).then(
    () => 'taken',
    (error: unknown) =>
      error instanceof Conflict ? (error.refused?.refusal ?? error.kind) : String(error),
  )
}

const fail = (step: Promise<unknown>) =>
  step.then(
    () => 'taken',
    (error: unknown) => (error instanceof Conflict ? error.kind : String(error)),
  )

const addB = (log: Log) => next(log, a.key, a.id, { kind: 'add_device', record: b.record })

test('a bad signature, a foreign prev, a skipped seq, another log, an unknown signer', async () => {
  const good = await addB(started)
  const bent = good.bytes.slice()
  bent[bent.length - 1] = (bent.at(-1) ?? 0) ^ 1
  expect(await why(started, (await parseEntry(engine, bent)) as Entry)).toBe('signature')
  const body = { kind: 'add_device', record: b.record } as const
  expect(await why(started, signed(a.key, { seq: 2n, prev: ZERO, signer: a.id, body }))).toBe(
    'prev',
  )
  expect(
    await why(started, signed(a.key, { seq: 3n, prev: genesis.hash, signer: a.id, body })),
  ).toBe('seq')
  const other = { log: '0b'.repeat(16), seq: 2n, prev: genesis.hash, signer: a.id, body }
  expect(await why(started, signed(a.key, other))).toBe('other_log')
  expect(await why(started, next(started, b.key, b.id, body))).toBe('signer')
})

test('a second genesis, the last device removed, a bad proof of possession', async () => {
  expect(
    await why(started, next(started, a.key, a.id, { kind: 'genesis', record: a.record })),
  ).toBe('seq')
  expect(await why(started, next(started, a.key, a.id, { kind: 'remove', id: a.id }))).toBe(
    'last_device',
  )
  const stolen = { ...b.record, noise: a.record.noise }
  expect(
    await why(started, next(started, a.key, a.id, { kind: 'add_device', record: stolen })),
  ).toBe('pop')
})

test('an enrolment key adds one device, once, and nothing else', async () => {
  const key = await seededSigningKey(seed('03'))
  const keyed = await started.append(
    engine,
    await next(started, a.key, a.id, {
      kind: 'enroll_key',
      key: key.public,
      expiresAt: 1n,
      label: 'ci',
    }),
  )
  const id = await keyId(engine, key.public)
  expect(await why(keyed, next(keyed, key, id, { kind: 'rename', id: a.id, name: 'x' }))).toBe(
    'signer',
  )
  const joined = await keyed.append(
    engine,
    await next(keyed, key, id, { kind: 'add_device', record: b.record }),
  )
  const c = await device('04', '14', 'box')
  expect(await why(joined, next(joined, key, id, { kind: 'add_device', record: c.record }))).toBe(
    'signer',
  )
})

test('a removed device signs nothing more', async () => {
  const both = await started.append(engine, await addB(started))
  const gone = await both.append(
    engine,
    await next(both, a.key, a.id, { kind: 'remove', id: b.id }),
  )
  expect(gone.state?.devices.has(b.id)).toBe(false)
  expect(gone.state?.removed.has(b.id)).toBe(true)
  expect(await why(gone, next(gone, b.key, b.id, { kind: 'rename', id: a.id, name: 'x' }))).toBe(
    'signer',
  )
})

test('an unknown kind, a byte left over and more than a kibibyte do not read', async () => {
  const good = await addB(started)
  const kind = good.bytes.slice()
  kind[16 + 16 + 8 + 32] = 9
  expect(await parseEntry(engine, kind)).toBeNull()
  expect(await parseEntry(engine, concat(good.bytes, Uint8Array.of(0)))).toBeNull()
  expect(await parseEntry(engine, new Uint8Array(1025))).toBeNull()
})

test("a relay's page cannot roll the log back, fork it or swap it", async () => {
  const both = await started.append(engine, await addB(started))
  expect(await fail(both.sync(engine, started.head, []))).toBe('shorter')
  const c = await device('04', '14', 'box')
  const fork = await next(started, a.key, a.id, { kind: 'add_device', record: c.record })
  expect(await fail(both.sync(engine, { ...both.head, head: fork.hash }, [genesis, fork]))).toBe(
    'forked',
  )
  expect(await fail(both.sync(engine, { ...both.head, head: fork.hash }, []))).toBe('forked')
  expect(await fail(both.sync(engine, { ...both.head, log: '0b'.repeat(16) }, []))).toBe(
    'other_log',
  )
  const grown = await started.sync(engine, both.head, both.entries)
  expect(grown.head).toEqual(both.head)
  expect(both.standing(started.head)).toBe('ahead')
  expect(started.standing(both.head)).toBe('behind')
  expect(both.standing({ ...both.head, head: fork.hash })).toBe('split')
})

test('a genesis must be signed by its own device', async () => {
  const body = { kind: 'genesis', record: a.record } as const
  const foreign = await signed(b.key, { seq: 1n, prev: ZERO, signer: b.id, body })
  expect(await why(Log.empty, foreign)).toBe('pop')
})

test('the verifier is strict: a malleable S, a signer of small order or out of form is refused', async () => {
  const message = new Uint8Array([1, 2, 3])
  const signature = await engine.sign(a.key, message)
  expect(await engine.verify(a.key.public, message, signature)).toBe(true)
  // S + L is the same scalar mod L: a loose verifier takes it, the daemon does not.
  const L = 2n ** 252n + 27742317777372353535851937790883648493n
  let s = 0n
  for (let at = 63; at >= 32; at -= 1) s = (s << 8n) | BigInt(signature[at] ?? 0)
  const bent = signature.slice()
  let big = s + L
  for (let at = 32; at < 64; at += 1) {
    bent[at] = Number(big & 255n)
    big >>= 8n
  }
  expect(await engine.verify(a.key.public, message, bent)).toBe(false)
  // Held before any engine is asked, so an engine that takes it changes nothing.
  expect(strictForm(a.key.public, signature)).toBe(true)
  expect(strictForm(a.key.public, bent)).toBe(false)
  expect(strictForm(a.key.public, concat(identityPoint(), signature.subarray(32)))).toBe(false)
  expect(await engine.verify(identityPoint(), message, signature)).toBe(false)
  expect(await engine.verify(new Uint8Array(32).fill(255), message, signature)).toBe(false)
})

function identityPoint(): Uint8Array {
  const point = new Uint8Array(32)
  point[0] = 1
  return point
}

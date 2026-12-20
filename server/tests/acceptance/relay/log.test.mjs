// relay trust log: an account's log over HTTP (docs/RELAY.md, "Trust log"): empty, a genesis, its
// pages after a `seq`; every refusal answered `400 {"error":"<label>"}` with the log unchanged, a
// stale entry `409` with the tip it missed, one `201` of two racing entries, an enrollment key
// that adds one device and none once it has expired; the log's bounds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { LIMIT, useRelay, device } from '../lib/relay.mjs'
import { Book, KIND, ZERO_HEAD, deviceBody, enrollKeyBody, entry, keyId, postLog, readLog, renameBody, sha256, take } from '../lib/trust.mjs'

const env = useRelay()
const LONG = { timeout: 120_000 }

// A new account with a log founded by a new device: { e, token, book, founder }.
async function founded() {
  const e = await env()
  const token = (await e.token()).access
  const founder = device()
  const book = new Book(founder)
  await take(e, token, book, book.genesis())
  return { e, token, book, founder }
}

// A refusal's status and its `error` (the relay's word, in its problem details).
const errorOf = (r) => [r.status, r.json?.error]

// Posts `bytes` and asserts `400 {"error": label}` and the log's tip unchanged.
async function refused(e, token, book, bytes, label) {
  assert.deepEqual(errorOf(await postLog(e, token, bytes)), [400, label], label)
  const tip = await readLog(e, token, book.seq)
  assert.equal(tip.json.seq, book.seq, `${label} moved the log`)
}

const flipLast = (bytes) => Buffer.concat([bytes.subarray(0, -1), Buffer.from([bytes.at(-1) ^ 1])])

test('relay trust log: an empty log, a genesis, and its pages after a seq', LIMIT, async () => {
  const e = await env()
  const token = (await e.token()).access
  const empty = await readLog(e, token)
  assert.deepEqual([empty.status, empty.json], [200, { seq: 0, entries: [] }])
  assert.equal(empty.headers.get('cache-control'), 'no-store')
  const founder = device()
  const book = new Book(founder)
  const genesis = book.genesis()
  await take(e, token, book, genesis)
  await take(e, token, book, book.next(KIND.rename, renameBody(keyId(founder.publicKey), 'desk')))
  const page = await readLog(e, token, 0)
  assert.deepEqual(Object.keys(page.json).sort(), ['entries', 'head', 'logId', 'more', 'seq'])
  assert.equal(page.json.logId, book.logId.toString('hex'))
  assert.equal(page.json.head, book.head.toString('hex'))
  assert.equal(page.json.more, false)
  assert.deepEqual(Buffer.from(page.json.entries[0], 'base64url'), genesis)
  assert.equal((await readLog(e, token, 1)).json.entries.length, 1)
  assert.deepEqual((await readLog(e, token, 2)).json.entries, [])
  for (const after of ['x', '-1', '1.5']) assert.equal((await readLog(e, token, after)).json.error, 'malformed')
  // A refusal is problem details (RFC 9457), the relay's word kept as its `error`.
  const bad = await readLog(e, token, 'x')
  assert.equal(bad.headers.get('content-type'), 'application/problem+json')
  assert.deepEqual(bad.json, { type: 'about:blank', title: 'Bad Request', status: 400, error: 'malformed' })
  const res = await fetch(`${e.origin}/v1/log`)
  assert.equal(res.status, 401)
})

test('relay trust log: every refusal is 400 with its label and changes nothing', LIMIT, async () => {
  const { e, token, book, founder } = await founded()
  const other = device()
  const at = (kind, body, signer = founder, over = {}) => entry({ logId: book.logId, seq: book.seq + 1, prev: book.head, kind, signer, body, ...over }).e
  const add = (dev) => deviceBody(book.logId, dev)
  const cases = [
    [randomBytes(1100), 'too_long'],
    [randomBytes(40), 'malformed'],
    [at(KIND.remove, Buffer.concat([keyId(other.publicKey), Buffer.from([0])])), 'trailing_bytes'],
    [at(9, Buffer.alloc(4)), 'unknown_kind'],
    [at(KIND.rename, renameBody(keyId(founder.publicKey), '')), 'bad_text'],
    [at(KIND.add, deviceBody(book.logId, other, { platform: 'plan9' })), 'bad_text'],
    [at(KIND.add, add(other), founder, { logId: randomBytes(16) }), 'other_log'],
    [at(KIND.genesis, add(other), other), 'genesis_exists'],
    [at(KIND.add, add(other), other), 'unknown_signer'],
    [flipLast(at(KIND.add, add(other))), 'bad_signature'],
    [at(KIND.add, flipLast(add(other))), 'bad_pop'],
    [at(KIND.add, add(founder)), 'id_taken'],
    [at(KIND.remove, keyId(other.publicKey)), 'unknown_target'],
    [at(KIND.rename, renameBody(keyId(other.publicKey), 'x')), 'unknown_target'],
    [at(KIND.remove, keyId(founder.publicKey)), 'last_device'],
  ]
  for (const [bytes, label] of cases) await refused(e, token, book, bytes, label)
  const fresh = (await e.token()).access
  const lone = device()
  const wrongStart = entry({ logId: randomBytes(16), seq: 1, prev: Buffer.alloc(32), kind: KIND.add, signer: lone, body: deviceBody(randomBytes(16), lone) }).e
  assert.deepEqual(errorOf(await postLog(e, fresh, wrongStart)), [400, 'no_genesis'])
  for (const body of ['{}', '{"entry":"!!"}', 'not json', JSON.stringify({ entry: 'AA', more: 1 })]) {
    assert.deepEqual(errorOf(await postLog(e, token, null, { body })), [400, 'malformed'], body)
  }
})

test('relay trust log: a stale entry is 409 with the tip it missed', LIMIT, async () => {
  const { e, token, book, founder } = await founded()
  const stale = book.next(KIND.rename, renameBody(keyId(founder.publicKey), 'one'))
  await take(e, token, book, book.next(KIND.rename, renameBody(keyId(founder.publicKey), 'two')))
  assert.deepEqual(await postLog(e, token, stale), { status: 409, json: { seq: 2, head: book.head.toString('hex') } })
  const empty = (await e.token()).access
  const ahead = entry({ logId: book.logId, seq: 2, prev: book.head, kind: KIND.genesis, signer: founder, body: deviceBody(book.logId, founder) }).e
  assert.deepEqual(await postLog(e, empty, ahead), { status: 409, json: { seq: 0, head: ZERO_HEAD } })
})

test('relay trust log: of two racing entries one is 201 and the other 409', LIMIT, async () => {
  const { e, token, book } = await founded()
  const [one, two] = [device(), device()].map((d) => book.next(KIND.add, deviceBody(book.logId, d)))
  const answers = await Promise.all([postLog(e, token, one), postLog(e, token, two)])
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409])
  const won = answers.find((a) => a.status === 201)
  assert.deepEqual(answers.find((a) => a.status === 409).json, won.json)
})

test('relay trust log: an enrollment key adds one device, never two, and none once it expired', LIMIT, async () => {
  const { e, token, book } = await founded()
  const key = device()
  const now = Math.floor(Date.now() / 1000)
  await take(e, token, book, book.next(KIND.enrollKey, enrollKeyBody(key.publicKey, now + 600)))
  await take(e, token, book, book.next(KIND.add, deviceBody(book.logId, device()), key))
  await refused(e, token, book, book.next(KIND.add, deviceBody(book.logId, device()), key), 'key_consumed')
  const late = device()
  await take(e, token, book, book.next(KIND.enrollKey, enrollKeyBody(late.publicKey, now + 2)))
  await new Promise((r) => setTimeout(r, 3000))
  await refused(e, token, book, book.next(KIND.add, deviceBody(book.logId, device()), late), 'expired')
  const gone = device()
  await take(e, token, book, book.next(KIND.enrollKey, enrollKeyBody(gone.publicKey, now - 1)))
  await refused(e, token, book, book.next(KIND.add, deviceBody(book.logId, device()), gone), 'expired')
})

test('relay trust log: at most 64 devices, 16 open enrollment keys and 4096 entries', LONG, async () => {
  const { e, token, book, founder } = await founded()
  for (let i = 1; i < 64; i += 1) await take(e, token, book, book.next(KIND.add, deviceBody(book.logId, device())))
  await refused(e, token, book, book.next(KIND.add, deviceBody(book.logId, device())), 'too_many_devices')
  const later = Math.floor(Date.now() / 1000) + 3600
  for (let i = 0; i < 16; i += 1) await take(e, token, book, book.next(KIND.enrollKey, enrollKeyBody(device().publicKey, later)))
  await refused(e, token, book, book.next(KIND.enrollKey, enrollKeyBody(device().publicKey, later)), 'too_many_keys')
  const id = keyId(founder.publicKey)
  while (book.seq < 4096) await take(e, token, book, book.next(KIND.rename, renameBody(id, `n${book.seq}`)))
  await refused(e, token, book, book.next(KIND.rename, renameBody(id, 'last')), 'log_full')
  const pages = [await readLog(e, token, 0), await readLog(e, token, 3840)]
  assert.deepEqual(pages.map((p) => [p.json.entries.length, p.json.more]), [[256, true], [256, false]])
  assert.equal(sha256(Buffer.from(pages[1].json.entries[255], 'base64url')).toString('hex'), book.head.toString('hex'))
})

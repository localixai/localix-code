// relay enrollment kept (docs/RELAY.md, "Enrollment"): a request is the store's, not a socket's.
// Each case is named after the sentence of the contract it proves, and runs on both stores (the
// restart case on Postgres alone: the memory store is gone with its process, as the contract says).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIMIT, useRelay, device, link, pendingLink, nextJson } from '../lib/relay.mjs'
import { KIND, bookOf, deviceBody, keyId, readLog, take, postLog } from '../lib/trust.mjs'
import { accepter, cancelFrame, newDevice } from '../lib/enroll.mjs'
import { currentStore } from '../lib/postgres.mjs'

const env = useRelay()
const restarting = useRelay()

async function setUp(which = env) {
  const e = await which()
  const { access } = await e.token()
  const [a, b] = [device(), device()]
  const aLink = await link(e, access, a)
  const bLink = await link(e, access, b)
  const n = newDevice(device())
  const { ws: nLink } = await pendingLink(e, access, n.dev)
  const logId = Buffer.from((await readLog(e, access, 0)).json.logId, 'hex')
  return { e, access, a, b, aLink, bLink, n, nLink, logId }
}

// The next step of `kind`; a `req` told again (a link's replay racing the request's broadcast,
// docs/RELAY.md "Enrollment") is read past while another step is awaited.
const step = async (ws, kind, ms) => {
  let frame = await nextJson(ws, ms)
  while (kind !== 'req' && frame.enroll?.req) frame = await nextJson(ws, ms)
  assert.deepEqual(Object.keys(frame.enroll ?? {}), [kind], `expected ${kind}, got ${JSON.stringify(frame)}`)
  return frame.enroll[kind]
}

// N asks, both trusted links hear it, A accepts and N hears the acc: the request and the accept.
async function accepted(s) {
  s.nLink.sendText(s.n.req)
  await step(s.nLink, 'held')
  const req = await step(s.aLink, 'req')
  await step(s.bLink, 'req')
  const one = accepter(s.a, req)
  s.aLink.sendText(one.acc)
  const acc = await step(s.nLink, 'acc')
  await step(s.bLink, 'cancel')
  return { req, one, acc }
}

test('relay enrollment kept: N\'s socket going cancels nothing; N comes back with the same req on a new socket and is answered held with the stage it left at, then the acc it missed', LIMIT, async () => {
  const s = await setUp()
  const { req, one } = await accepted(s)
  s.nLink.close()
  const { ws: again } = await pendingLink(s.e, s.access, s.n.dev)
  again.sendText(s.n.req)
  const held = await step(again, 'held')
  assert.equal(held.stage, 'accepted')
  assert.ok(held.leftMs > 0 && held.leftMs <= 60_000, `the reveal's sixty seconds were not restarted: ${held.leftMs}`)
  const acc = await step(again, 'acc')
  assert.equal(acc.signer, s.a.id)
  again.sendText(s.n.reveal(acc, s.logId, s.a.publicKey).frame)
  assert.ok(one.check(await step(s.aLink, 'rev')).kept)
  assert.equal(req.from, s.n.dev.id)
})

test('relay enrollment kept: a req with a kept rid and other fields, or from another device, is dropped', LIMIT, async () => {
  const s = await setUp()
  s.nLink.sendText(s.n.req)
  await step(s.nLink, 'held')
  await step(s.aLink, 'req')
  const changed = JSON.parse(s.n.req)
  changed.enroll.req.name = 'other'
  s.nLink.sendText(JSON.stringify(changed))
  const stranger = newDevice(device())
  const { ws: strangerLink } = await pendingLink(s.e, s.access, stranger.dev)
  const borrowed = JSON.parse(stranger.req)
  borrowed.enroll.req.rid = changed.enroll.req.rid
  strangerLink.sendText(JSON.stringify(borrowed))
  const fresh = newDevice(s.n.dev)
  s.nLink.sendText(fresh.req)
  assert.equal((await step(s.nLink, 'held')).rid, JSON.parse(fresh.req).enroll.req.rid)
  assert.equal((await step(s.aLink, 'req')).rid, JSON.parse(fresh.req).enroll.req.rid)
})

test('relay enrollment kept: the relay restarting loses nothing; a deadline is a moment, never a span started again', { ...LIMIT, skip: currentStore() === 'memory' && 'the memory store is gone with its process' }, async () => {
  const s = await setUp(restarting)
  await accepted(s)
  await new Promise((resolve) => setTimeout(resolve, 1100))
  await s.e.relay.restart()
  const aLink = await link(s.e, s.access, s.a)
  const { ws: again } = await pendingLink(s.e, s.access, s.n.dev)
  again.sendText(s.n.req)
  const held = await step(again, 'held')
  assert.equal(held.stage, 'accepted')
  assert.ok(held.leftMs <= 59_000, `the reveal kept its moment: ${held.leftMs}`)
  const acc = await step(again, 'acc')
  again.sendText(s.n.reveal(acc, s.logId, s.a.publicKey).frame)
  assert.equal((await step(aLink, 'rev')).rid, JSON.parse(s.n.req).enroll.req.rid)
})

test('relay enrollment kept: how a request ended is kept so an N that comes back late is told rather than left waiting', LIMIT, async () => {
  const s = await setUp()
  s.nLink.sendText(s.n.req)
  await step(s.nLink, 'held')
  const req = await step(s.aLink, 'req')
  await step(s.bLink, 'req')
  s.aLink.sendText(cancelFrame(req.rid, 'denied'))
  await step(s.nLink, 'cancel')
  s.nLink.close()
  const { ws: again } = await pendingLink(s.e, s.access, s.n.dev)
  again.sendText(s.n.req)
  assert.equal((await step(again, 'held')).leftMs, 0)
  assert.deepEqual(await step(again, 'cancel'), { rid: req.rid, reason: 'denied' })
})

test('relay enrollment kept: busy or unavailable declines for that device alone, and ends the request only when every trusted device holding a link declined', LIMIT, async () => {
  const s = await setUp()
  s.nLink.sendText(s.n.req)
  await step(s.nLink, 'held')
  const req = await step(s.aLink, 'req')
  await step(s.bLink, 'req')
  s.aLink.sendText(cancelFrame(req.rid, 'unavailable'))
  // The last device to decline names the end: B's decline comes after A's is kept.
  await new Promise((resolve) => setTimeout(resolve, 300))
  s.bLink.sendText(cancelFrame(req.rid, 'busy'))
  assert.deepEqual(await step(s.nLink, 'cancel'), { rid: req.rid, reason: 'busy' })
})

test('relay enrollment kept: the add and the outcome are one write; a request not revealed is 400 enrollment and nothing is written', LIMIT, async () => {
  const s = await setUp()
  const { req, one, acc } = await accepted(s)
  const book = bookOf(s.e, s.access)
  const add = book.next(KIND.add, deviceBody(s.logId, s.n.dev))
  const early = await postLog(s.e, s.access, null, { body: JSON.stringify({ entry: Buffer.from(add).toString('base64url'), rid: req.rid }) })
  assert.deepEqual([early.status, early.json], [400, { error: 'enrollment' }])
  assert.equal((await readLog(s.e, s.access, 0)).json.seq, book.seq)
  s.nLink.sendText(s.n.reveal(acc, s.logId, s.a.publicKey).frame)
  const checked = one.check(await step(s.aLink, 'rev'))
  s.nLink.sendText(cancelFrame(req.rid, 'user'))
  assert.deepEqual(await step(s.aLink, 'cancel'), { rid: req.rid, reason: 'user' })
  const late = await postLog(s.e, s.access, null, {
    body: JSON.stringify({ entry: Buffer.from(book.next(KIND.add, checked.body)).toString('base64url'), rid: req.rid }),
  })
  assert.deepEqual([late.status, late.json], [400, { error: 'enrollment' }])
  assert.equal((await readLog(s.e, s.access, 0)).json.seq, book.seq)
})

test('relay enrollment kept: an add the log refuses ends the request trust_conflict on both sides', LIMIT, async () => {
  const s = await setUp()
  const { req, one, acc } = await accepted(s)
  s.nLink.sendText(s.n.reveal(acc, s.logId, s.a.publicKey).frame)
  const checked = one.check(await step(s.aLink, 'rev'))
  const broken = Buffer.from(checked.body)
  broken[broken.length - 1] ^= 1
  const book = bookOf(s.e, s.access)
  const r = await postLog(s.e, s.access, null, {
    body: JSON.stringify({ entry: Buffer.from(book.next(KIND.add, broken)).toString('base64url'), rid: req.rid }),
  })
  assert.deepEqual([r.status, r.json], [400, { error: 'bad_pop' }])
  assert.deepEqual(await step(s.nLink, 'cancel'), { rid: req.rid, reason: 'trust_conflict' })
  assert.deepEqual(await step(s.aLink, 'cancel'), { rid: req.rid, reason: 'trust_conflict' })
})

test('relay enrollment kept: the A that accepted removed from the log ends the request approver_gone', LIMIT, async () => {
  const s = await setUp()
  const { req } = await accepted(s)
  const book = bookOf(s.e, s.access)
  await take(s.e, s.access, book, book.next(KIND.remove, keyId(s.a.publicKey), s.b))
  assert.deepEqual(await step(s.nLink, 'cancel'), { rid: req.rid, reason: 'approver_gone' })
})

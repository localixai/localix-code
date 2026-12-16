// relay enrollment (docs/RELAY.md, "Enrollment"): a new device's request reaches every trusted
// link with its `from`; the first `acc` goes to it and the other trusted links are told `cancel
// accepted`; `rev` reaches the accepter, both ends compute the same code, the accepter adds the
// device naming the request and `done` reaches it. A reveal that breaks its commitment and codes
// that differ end in `cancel`; a request must name the key its link proved; a device's sixth
// request in ten minutes, an account's eleventh, and any after three refusals, is `cancel limited`
// with `retryAfterMs` until the bound passes; an `acc` past the request's time is `cancel timeout`.
// Every kept request is answered `held` before a trusted device hears of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { LIMIT, useRelay, device, link, pendingLink, nextJson } from '../lib/relay.mjs'
import { KIND, bookOf, readLog, take } from '../lib/trust.mjs'
import { accepter, cancelFrame, doneFrame, newDevice } from '../lib/enroll.mjs'

const env = useRelay()
const strict = useRelay({ limits: { enroll_requests: 10, enroll_requests_per_device: 10 }, timing: { enroll_block: 3, enroll_request: 2 } })

// An account with two trusted links and a new device's pending link: { e, access, a, b, n, nLink, logId }.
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
const step = async (ws, kind) => {
  let frame = await nextJson(ws)
  while (kind !== 'req' && frame.enroll?.req) frame = await nextJson(ws)
  assert.deepEqual(Object.keys(frame.enroll ?? {}), [kind], `expected ${kind}, got ${JSON.stringify(frame)}`)
  return frame.enroll[kind]
}

test('relay enrollment: request, the first accept, reveal, the same code on both ends, the entry and done', LIMIT, async () => {
  const s = await setUp()
  s.nLink.sendText(s.n.req)
  const held = await step(s.nLink, 'held')
  assert.equal(held.stage, 'waiting')
  assert.ok(held.leftMs > 290_000 && held.leftMs <= 300_000)
  const req = await step(s.aLink, 'req')
  assert.equal(req.from, s.n.dev.id)
  assert.deepEqual(await step(s.bLink, 'req'), req)
  const first = accepter(s.a, req)
  s.aLink.sendText(first.acc)
  const acc = await step(s.nLink, 'acc')
  assert.equal(acc.signer, s.a.id)
  assert.deepEqual(await step(s.bLink, 'cancel'), { rid: req.rid, reason: 'accepted' })
  s.bLink.sendText(accepter(s.b, req).acc)
  assert.deepEqual(await step(s.bLink, 'cancel'), { rid: req.rid, reason: 'accepted' })

  const shown = s.n.reveal(acc, s.logId, s.a.publicKey)
  s.nLink.sendText(shown.frame)
  const checked = first.check(await step(s.aLink, 'rev'))
  assert.ok(checked.kept)
  assert.equal(checked.code, shown.code, 'the two ends computed different codes')
  const book = bookOf(s.e, s.access)
  await take(s.e, s.access, book, book.next(KIND.add, checked.body), { rid: req.rid })
  assert.equal((await nextJson(s.nLink, 5000, { log: true })).log.seq, book.seq)
  assert.deepEqual(await step(s.nLink, 'done'), { rid: req.rid, seq: book.seq })
  s.aLink.sendText(doneFrame(req.rid, book.seq))
})

test('relay enrollment: a reveal that breaks its commitment, and codes that differ, end in cancel', LIMIT, async () => {
  const s = await setUp()
  for (const reason of ['commitment', 'mismatch']) {
    const n = newDevice(s.n.dev)
    s.nLink.sendText(n.req)
    await step(s.nLink, 'held')
    const req = await step(s.aLink, 'req')
    await step(s.bLink, 'req')
    const a = accepter(s.a, req)
    s.aLink.sendText(a.acc)
    const acc = await step(s.nLink, 'acc')
    await step(s.bLink, 'cancel')
    if (reason === 'commitment') n.e = newDevice(s.n.dev).e
    const shown = n.reveal(acc, s.logId, s.a.publicKey)
    s.nLink.sendText(shown.frame)
    const checked = a.check(await step(s.aLink, 'rev'))
    assert.equal(checked.kept, reason !== 'commitment')
    s.aLink.sendText(cancelFrame(req.rid, reason))
    assert.deepEqual(await step(s.nLink, 'cancel'), { rid: req.rid, reason })
  }
})

test('relay enrollment: a request naming another key is dropped, and a device\'s sixth in ten minutes is limited with retryAfterMs', LIMIT, async () => {
  const s = await setUp()
  s.nLink.sendText(newDevice(device()).req)
  const asked = []
  for (let i = 0; i < 6; i += 1) {
    const n = newDevice(s.n.dev)
    asked.push(JSON.parse(n.req).enroll.req.rid)
    s.nLink.sendText(n.req)
  }
  for (const rid of asked.slice(0, 5)) {
    assert.equal((await step(s.nLink, 'held')).rid, rid)
    assert.equal((await step(s.aLink, 'req')).rid, rid)
  }
  const limited = await step(s.nLink, 'cancel')
  assert.deepEqual([limited.rid, limited.reason], [asked[5], 'limited'])
  assert.ok(limited.retryAfterMs > 590_000 && limited.retryAfterMs <= 600_000)
})

test('relay enrollment: three refusals block the account until the block ends, and a late accept is timeout', LIMIT, async () => {
  const s = await setUp(strict)
  for (const reason of ['denied', 'mismatch', 'commitment']) {
    s.nLink.sendText(newDevice(s.n.dev).req)
    await step(s.nLink, 'held')
    const req = await step(s.aLink, 'req')
    await step(s.bLink, 'req')
    s.aLink.sendText(cancelFrame(req.rid, reason))
    assert.deepEqual(await step(s.nLink, 'cancel'), { rid: req.rid, reason })
    assert.deepEqual(await step(s.bLink, 'cancel'), { rid: req.rid, reason })
  }
  const blocked = newDevice(s.n.dev)
  s.nLink.sendText(blocked.req)
  const limited = await step(s.nLink, 'cancel')
  assert.deepEqual([limited.rid, limited.reason], [JSON.parse(blocked.req).enroll.req.rid, 'limited'])
  assert.ok(limited.retryAfterMs > 0 && limited.retryAfterMs <= 3000)
  await wait(3500)
  const later = newDevice(s.n.dev)
  s.nLink.sendText(later.req)
  await step(s.nLink, 'held')
  const req = await step(s.aLink, 'req')
  assert.equal(req.rid, JSON.parse(later.req).enroll.req.rid)
  await wait(2500)
  s.aLink.sendText(accepter(s.a, req).acc)
  assert.deepEqual(await step(s.aLink, 'cancel'), { rid: req.rid, reason: 'timeout' })
})

// docs/SESSION.md, "What the page asks": `GET /auth/computers` passes the relay's `Revision`, and
// `?wait=<revision>` is the relay's held request, held as long as the relay holds it (past the
// service's own `upstream` deadline), its `304` passed as `304` with the same revision; a `wait`
// of another form is `400`, the relay not asked. The relay is the same process's, reached in the
// process: a machine's link to it is the change that wakes a held request, and what the relay is
// not asked is seen as no relay token refreshed for a fresh session.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { device, link } from '../lib/relay.mjs'
import { LIMIT, SESSION, get, relayToken, signIn, startSession } from '../lib/session.mjs'

// The service's own calls end after 1 s; the relay holds a request on an unchanged list for 4 s.
const h = await startSession({ timing: { upstream: 1 }, relayTiming: { computers_wait: 4 } })
const REVISION = /^[0-9a-f]{16}$/

const asked = (session, query = '') => get(h, `/computers${query}`, { cookies: { [SESSION]: session } })

// The relay's own `GET /v1/computers` for `who`'s account, with a page's token.
const atRelay = (who) => fetch(`${h.relay.base}/v1/computers`, { headers: { authorization: `Bearer ${relayToken(h, who, 'code-web')}` } })

// A request held on `revision`, and whether it is answered yet.
function held(session, revision) {
  const state = { answered: false, at: Date.now() }
  state.answer = asked(session, `?wait=${revision}`).then((res) => {
    state.answered = true
    state.took = Date.now() - state.at
    return res
  })
  return state
}

test("GET /auth/computers passes the relay's list with its Revision header", LIMIT, async () => {
  const who = h.op.person()
  const ws = await link(h.env, relayToken(h, who), device())
  const done = await signIn(h, who)
  const res = await asked(done.session)
  const own = await atRelay(who)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('revision'), REVISION)
  assert.equal(res.headers.get('revision'), own.headers.get('revision'))
  assert.equal(await res.text(), await own.text())
  ws.destroy()
})

test("GET /auth/computers?wait=<revision> asks the relay's held request and is held as long as the relay holds it, past the service's upstream deadline", LIMIT, async () => {
  const who = h.op.person()
  const done = await signIn(h, who)
  const first = await asked(done.session)
  const revision = first.headers.get('revision')
  assert.deepEqual(await first.json(), [])
  const hold = held(done.session, revision)
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(hold.answered, false, 'the request was answered before the change')
  const machine = device()
  const ws = await link(h.env, relayToken(h, who), machine)
  const res = await hold.answer
  assert.equal(res.status, 200)
  assert.match(res.headers.get('revision'), REVISION)
  assert.notEqual(res.headers.get('revision'), revision)
  assert.deepEqual((await res.json()).map((c) => c.device), [machine.id])
  ws.destroy()
})

test("the relay's 304 is 304 with the same Revision and no body", LIMIT, async () => {
  const done = await signIn(h)
  const revision = (await asked(done.session)).headers.get('revision')
  const hold = held(done.session, revision)
  const res = await hold.answer
  assert.ok(hold.took >= 3500, `answered after ${hold.took} ms, before the relay's bound`)
  assert.equal(res.status, 304)
  assert.equal(res.headers.get('revision'), revision)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(await res.text(), '')
})

test('a wait that is not 1 to 64 letters and digits, or given twice, is 400 {"error":"malformed"}, the relay not asked', LIMIT, async () => {
  const done = await signIn(h)
  const before = h.op.refreshes().length
  for (const query of ['?wait=', '?wait=a-b', '?wait=a&wait=b', `?wait=${'a'.repeat(65)}`]) {
    const res = await asked(done.session, query)
    assert.equal(res.status, 400, query)
    assert.equal((await res.json()).error, 'malformed')
  }
  assert.equal(h.op.refreshes().length, before)
})

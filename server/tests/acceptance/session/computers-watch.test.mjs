// docs/SESSION.md, "What the page asks": `GET /auth/computers` passes the relay's `Revision`, and
// `?wait=<revision>` is the relay's held request, held as long as the relay holds it (past the
// service's own `upstream` deadline), its `304` passed as `304` with the same revision; a `wait`
// of another form is `400`, the relay not asked.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIMIT, SESSION, get, signIn, startSession } from '../lib/session.mjs'

// The service's calls to the relay end after 1 s; the relay below holds longer.
const h = await startSession({ timing: { upstream: 1 } })
const LIST = '[{"device":"cccccccccccccccccccccccccccccccc","online":true}]'

const asked = (session, query = '') => get(h, `/computers${query}`, { cookies: { [SESSION]: session } })

test("GET /auth/computers passes the relay's list with its Revision header", LIMIT, async () => {
  const done = await signIn(h)
  h.relay.answers['/v1/computers'] = { status: 200, body: LIST, headers: { revision: '00aa00aa00aa00aa' } }
  const res = await asked(done.session)
  delete h.relay.answers['/v1/computers']
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('revision'), '00aa00aa00aa00aa')
  assert.equal(await res.text(), LIST)
  assert.equal(h.relay.seen.at(-1).query, '')
})

test("GET /auth/computers?wait=<revision> asks the relay's held request and is held as long as the relay holds it, past the service's upstream deadline", LIMIT, async () => {
  const done = await signIn(h)
  h.relay.answers['/v1/computers'] = { status: 200, body: LIST, headers: { revision: '11bb11bb11bb11bb' }, delayMs: 2500 }
  const res = await asked(done.session, '?wait=00aa00aa00aa00aa')
  delete h.relay.answers['/v1/computers']
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('revision'), '11bb11bb11bb11bb')
  assert.equal(await res.text(), LIST)
  assert.equal(h.relay.seen.at(-1).query, '?wait=00aa00aa00aa00aa')
})

test("the relay's 304 is 304 with the same Revision and no body", LIMIT, async () => {
  const done = await signIn(h)
  h.relay.answers['/v1/computers'] = { status: 304, body: '', headers: { revision: '00aa00aa00aa00aa' }, delayMs: 1500 }
  const res = await asked(done.session, '?wait=00aa00aa00aa00aa')
  delete h.relay.answers['/v1/computers']
  assert.equal(res.status, 304)
  assert.equal(res.headers.get('revision'), '00aa00aa00aa00aa')
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(await res.text(), '')
})

test('a wait that is not 1 to 64 letters and digits, or given twice, is 400 {"error":"malformed"}, the relay not asked', LIMIT, async () => {
  const done = await signIn(h)
  const before = h.relay.seen.length
  for (const query of ['?wait=', '?wait=a-b', '?wait=a&wait=b', `?wait=${'a'.repeat(65)}`]) {
    const res = await asked(done.session, query)
    assert.equal(res.status, 400, query)
    assert.deepEqual(await res.json(), { error: 'malformed' })
  }
  assert.equal(h.relay.seen.length, before)
})

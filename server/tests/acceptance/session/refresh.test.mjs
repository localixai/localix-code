// docs/SESSION.md, "A session", the relay's token: asked by a refresh naming the relay as
// `resource` when a request needs one, one refresh at a time for a session (the store's row
// locked for the exchange), a refresh that does not answer leaving the session as it was (503),
// and `invalid_grant` ending it. The relay is the same process's, reached in the process: the
// one fresh token is seen as one refresh at the issuer.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIMIT, SESSION, get, signIn, startSession } from '../lib/session.mjs'

const h = await startSession()
const machines = (session) => get(h, '/machines', { cookies: { [SESSION]: session } })

test('the relay\'s token is asked when a request needs one, and held: a second request asks no refresh', LIMIT, async () => {
  const done = await signIn(h)
  const before = h.op.refreshes().length
  assert.equal((await machines(done.session)).status, 200)
  assert.equal((await machines(done.session)).status, 200)
  const asked = h.op.refreshes().slice(before)
  assert.deepEqual(asked, [{ grant: 'refresh_token', resource: h.relay.base }])
})

test('one refresh runs at a time for a session: two concurrent requests take one fresh token', LIMIT, async () => {
  const done = await signIn(h)
  const before = h.op.refreshes().length
  h.op.plan.push({ delay: 400 })
  const [a, b] = await Promise.all([machines(done.session), machines(done.session)])
  assert.deepEqual([a.status, b.status], [200, 200])
  assert.equal(h.op.refreshes().length - before, 1)
})

test('a refresh that does not answer leaves the session as it was and answers 503', LIMIT, async () => {
  const done = await signIn(h)
  h.op.plan.push('down')
  const failed = await machines(done.session)
  assert.equal(failed.status, 503)
  assert.equal((await failed.json()).error, 'unavailable')
  assert.equal(failed.headers.get('set-cookie'), null)
  assert.equal((await machines(done.session)).status, 200)
})

test('a refresh the issuer refuses as gone (invalid_grant) ends the session', LIMIT, async () => {
  const done = await signIn(h)
  h.op.plan.push('gone')
  const ended = await machines(done.session)
  assert.equal(ended.status, 401)
  assert.equal((await ended.json()).error, 'signed_out')
  const after = await get(h, '/session', { cookies: { [SESSION]: done.session } })
  assert.deepEqual(await after.json(), { signedIn: false })
})

test('a page that leaves during a refresh loses nothing: the rotated token is stored and the next request uses it', LIMIT, async () => {
  const done = await signIn(h)
  const before = h.op.refreshes().length
  h.op.plan.push({ delay: 400 })
  const left = get(h, '/machines', { cookies: { [SESSION]: done.session }, signal: AbortSignal.timeout(100) })
  await assert.rejects(left)
  await new Promise((r) => setTimeout(r, 700))
  const next = await machines(done.session)
  assert.equal(next.status, 200)
  assert.equal(h.op.refreshes().length - before, 1)
})

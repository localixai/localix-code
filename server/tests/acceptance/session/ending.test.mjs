// docs/SESSION.md, "What the page asks" (signout) and "The issuer's back-channel": a session ends
// by sign-out, its refresh token revoked at the issuer, and by the issuer's logout token for its
// `sid` or its account; a token seen before, or one that does not verify, is 400. The metrics
// count requests by endpoint and status, on their own listener.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIMIT, SESSION, cookiesOf, get, post, request, signIn, startSession } from '../lib/session.mjs'

const h = await startSession()
const signedIn = async (session) => (await (await get(h, '/session', { cookies: { [SESSION]: session } })).json()).signedIn
const logout = (token, headers = {}) =>
  request(h, 'POST', '/backchannel', { headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams({ logout_token: token }).toString() })

test('POST /auth/signout revokes the refresh token at the issuer, deletes the session and clears the cookie: 204', LIMIT, async () => {
  const done = await signIn(h)
  const revoked = h.op.revoked.length
  const res = await post(h, '/signout', undefined, done.session)
  assert.equal(res.status, 204)
  assert.match(cookiesOf(res)[SESSION].raw, /Max-Age=0;/)
  assert.equal(h.op.revoked.length, revoked + 1)
  assert.equal(await signedIn(done.session), false)
})

test('signout is 204 also when there was no session', LIMIT, async () => {
  const res = await post(h, '/signout', undefined, null)
  assert.equal(res.status, 204)
})

test('the back-channel for a sid ends every session of that sid, and no other', LIMIT, async () => {
  const who = h.op.person()
  const a = await signIn(h, who)
  const b = await signIn(h, who)
  const other = await signIn(h, { ...h.op.person(), sub: who.sub })
  const res = await logout(h.op.logoutToken({ sid: who.sid }))
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('set-cookie'), null)
  assert.equal(res.headers.get('location'), null)
  assert.deepEqual([await signedIn(a.session), await signedIn(b.session), await signedIn(other.session)], [false, false, true])
})

test('the back-channel with a sub alone ends every session of that account', LIMIT, async () => {
  const who = h.op.person()
  const a = await signIn(h, who)
  const b = await signIn(h, { ...h.op.person(), sub: who.sub })
  const stranger = await signIn(h)
  assert.equal((await logout(h.op.logoutToken({ sub: who.sub }))).status, 200)
  assert.deepEqual([await signedIn(a.session), await signedIn(b.session), await signedIn(stranger.session)], [false, false, true])
})

test('200 when taken also when no session matched; a jti seen in the last 2 minutes is 400', LIMIT, async () => {
  const token = h.op.logoutToken({ sid: 'nobody' })
  assert.equal((await logout(token)).status, 200)
  assert.equal((await logout(token)).status, 400)
})

test('a logout token that does not verify, is not for this client, is stale, carries a nonce or lacks the event is 400', LIMIT, async () => {
  const done = await signIn(h)
  const sid = done.who.sid
  const now = Math.floor(Date.now() / 1000)
  const good = h.op.logoutToken({ sid })
  const [head, body] = good.split('.')
  const bad = [
    `${head}.${body}.${'A'.repeat(342)}`,
    h.op.logoutToken({ sid, aud: 'another-client' }),
    h.op.logoutToken({ sid, iat: now - 600 }),
    h.op.logoutToken({ sid, nonce: 'n' }),
    h.op.logoutToken({ sid, events: {} }),
    'not-a-jwt',
  ]
  for (const token of bad) assert.equal((await logout(token)).status, 400)
  assert.equal((await request(h, 'POST', '/backchannel', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'x=1' })).status, 400)
  assert.equal(await signedIn(done.session), true)
})

test('the back-channel is the issuer\'s: it needs none of the page\'s headers', LIMIT, async () => {
  const done = await signIn(h)
  const res = await logout(h.op.logoutToken({ sid: done.who.sid }), { 'sec-fetch-site': 'cross-site' })
  assert.equal(res.status, 200)
  assert.equal(await signedIn(done.session), false)
})

test('/metrics, on metrics_bind only, counts requests by endpoint and outcome with no id', LIMIT, async () => {
  const text = await (await fetch(h.metrics)).text()
  assert.match(text, /session_requests_total\{endpoint="signout",status="204"\} \d+/)
  assert.match(text, /session_requests_total\{endpoint="backchannel",status="400"\} \d+/)
  assert.doesNotMatch(text, /person-|sid-/)
  assert.equal((await request(h, 'GET', `${h.root}/metrics`)).status, 404)
})

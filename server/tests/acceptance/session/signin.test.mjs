// docs/SESSION.md, "Signing in" and "Cookies": the flow from `/auth/signin` to the callback against
// the stand-in provider, each refusal of the callback, and the cookies' attributes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FLOW, LIMIT, SESSION, atIssuer, cookiesOf, get, signIn, startSession, startSignIn } from '../lib/session.mjs'

const h = await startSession()

test('GET /auth/signin keeps a flow, sets its cookie and answers 303 to the authorization endpoint with the contract\'s parameters', LIMIT, async () => {
  const { res, flow, location } = await startSignIn(h, { provider: 'github', return: '/m/1' })
  assert.equal(res.status, 303)
  assert.match(flow, /^[A-Za-z0-9_-]{43}$/)
  const url = new URL(location)
  assert.equal(`${url.origin}${url.pathname}`, `${h.op.issuer}/authorize`)
  const q = Object.fromEntries(url.searchParams)
  assert.equal(q.response_type, 'code')
  assert.equal(q.client_id, 'code-web')
  assert.equal(q.redirect_uri, `${h.origin}/auth/callback`)
  assert.equal(q.scope, 'openid email profile')
  assert.equal(q.code_challenge_method, 'S256')
  assert.match(q.code_challenge, /^[A-Za-z0-9_-]{43}$/)
  assert.match(q.state, /^[A-Za-z0-9_-]{22}$/)
  assert.match(q.nonce, /^[A-Za-z0-9_-]{22}$/)
  assert.equal(q.provider, 'github')
  assert.equal(q.prompt, undefined)
})

test('a sign-in ends with the session\'s cookie and a 303 to the return path', LIMIT, async () => {
  const done = await signIn(h, h.op.person(), { query: { return: '/m/1?tab=2' } })
  assert.equal(done.res.status, 303)
  assert.equal(done.location, '/m/1?tab=2')
  assert.match(done.session, /^[A-Za-z0-9_-]{43}$/)
  const res = await get(h, '/session', { cookies: { [SESSION]: done.session } })
  const body = await res.json()
  assert.equal(body.signedIn, true)
  assert.deepEqual(body.account, { issuer: h.op.issuer, sub: done.who.sub })
})

test('both cookies are __Host- prefixed with Path=/, Secure, HttpOnly, SameSite=Lax and no Domain; the flow\'s lives 600 s', LIMIT, async () => {
  const { res } = await startSignIn(h)
  const flow = cookiesOf(res)[FLOW].raw
  assert.match(flow, /^__Host-localix_code_flow=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=600; Secure; HttpOnly; SameSite=Lax$/)
  const done = await signIn(h)
  const session = done.cookies[SESSION].raw
  assert.match(session, /^__Host-localix_code=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=\d+; Secure; HttpOnly; SameSite=Lax$/)
  assert.ok(Number(/Max-Age=(\d+)/.exec(session)[1]) > 2_500_000)
  assert.match(done.cookies[FLOW].raw, /Max-Age=0;/)
  assert.ok(!/Domain/i.test(flow + session))
})

test('a return path that is not of this origin is /', LIMIT, async () => {
  for (const back of ['//evil.example/x', 'https://evil.example', 'x', '/\\evil', `/${'a'.repeat(2048)}`]) {
    const done = await signIn(h, h.op.person(), { query: { return: back } })
    assert.equal(done.location, '/', back)
  }
})

test('quiet: prompt=none, and the issuer\'s login_required comes back as ?signin=login_required', LIMIT, async () => {
  h.op.as = null
  const before = h.op.calls.length
  const { flow, location } = await startSignIn(h, { quiet: '1', return: '/x' })
  assert.equal(new URL(location).searchParams.get('prompt'), 'none')
  const back = new URL(await atIssuer(location))
  const res = await get(h, `${h.root}${back.pathname}${back.search}`, { cookies: { [FLOW]: flow } })
  assert.equal(res.status, 303)
  assert.equal(res.headers.get('location'), '/x?signin=login_required')
  assert.equal(cookiesOf(res)[SESSION], undefined)
  assert.equal(h.op.calls.length, before)
})

test('the issuer\'s error is its own code when it is a-z_ of 1 to 64 characters, else error', LIMIT, async () => {
  for (const [error, shown] of [['access_denied', 'access_denied'], ['Bad-Code', 'error']]) {
    h.op.as = h.op.person()
    h.op.error = error
    const { flow, location } = await startSignIn(h, { return: '/y' })
    const back = new URL(await atIssuer(location))
    const res = await get(h, `${h.root}${back.pathname}${back.search}`, { cookies: { [FLOW]: flow } })
    assert.equal(res.headers.get('location'), `/y?signin=${shown}`)
  }
})

test('no flow cookie, an unknown flow, or a state that is not the flow\'s: 303 to / with ?signin=forged, nothing exchanged', LIMIT, async () => {
  h.op.as = h.op.person()
  const before = h.op.calls.length
  const { flow, location } = await startSignIn(h, { return: '/z' })
  const back = new URL(await atIssuer(location))
  const callback = `${h.root}${back.pathname}`
  const code = back.searchParams.get('code')
  const state = back.searchParams.get('state')
  for (const [cookies, query] of [[{}, { code, state }], [{ [FLOW]: 'x'.repeat(43) }, { code, state }], [{ [FLOW]: flow }, { code, state: 'wrong' }]]) {
    const res = await get(h, `${callback}?${new URLSearchParams(query)}`, { cookies })
    assert.equal(res.status, 303)
    assert.equal(res.headers.get('location'), '/?signin=forged')
    assert.equal(cookiesOf(res)[SESSION], undefined)
  }
  assert.equal(h.op.calls.length, before)
})

test('the flow is taken out at once: a replayed callback is forged', LIMIT, async () => {
  const done = await signIn(h)
  assert.ok(done.session)
  const again = await get(h, done.callback, { cookies: { [FLOW]: done.flow } })
  assert.equal(again.headers.get('location'), '/?signin=forged')
  assert.equal(cookiesOf(again)[SESSION], undefined)
})

test('an ID token whose nonce is not the flow\'s: ?signin=failed, nothing kept', LIMIT, async () => {
  h.op.nonce = 'not-the-flows'
  const done = await signIn(h, h.op.person(), { query: { return: '/n' } })
  assert.equal(done.location, '/n?signin=failed')
  assert.equal(done.session, undefined)
})

test('UserInfo\'s sub must be the ID token\'s, else ?signin=failed', LIMIT, async () => {
  h.op.userinfoSub = 'someone-else'
  try {
    const done = await signIn(h, h.op.person(), { query: { return: '/u' } })
    assert.equal(done.location, '/u?signin=failed')
    assert.equal(done.session, undefined)
  } finally {
    h.op.userinfoSub = null
  }
})

test('a browser that signs in again gets a new session; the old one ends as by signout', LIMIT, async () => {
  const first = await signIn(h)
  const revoked = h.op.revoked.length
  const second = await signIn(h, h.op.person(), { old: first.session })
  assert.notEqual(second.session, first.session)
  assert.equal(h.op.revoked.length, revoked + 1)
  const old = await get(h, '/session', { cookies: { [SESSION]: first.session } })
  assert.deepEqual(await old.json(), { signedIn: false })
})

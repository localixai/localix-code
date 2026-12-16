// docs/SESSION.md, "What the page asks": who is signed in, the relay's three reads passed as they
// came, the ticket and the renewal, the same-origin check of every change, and the cookie never
// leaving the service: the relay sees the account's token and the page's origin, nothing else.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { LIMIT, PAGE, SESSION, cookiesOf, get, post, request, signIn, startSession } from '../lib/session.mjs'

const h = await startSession()
const DEVICE = 'a'.repeat(32)

test('GET /auth/session is 200 always: {"signedIn":false} with no session, and an unknown value is cleared', LIMIT, async () => {
  const none = await get(h, '/session')
  assert.equal(none.status, 200)
  assert.deepEqual(await none.json(), { signedIn: false })
  const unknown = await get(h, '/session', { cookies: { [SESSION]: 'x'.repeat(43) } })
  assert.deepEqual(await unknown.json(), { signedIn: false })
  assert.match(cookiesOf(unknown)[SESSION].raw, /Max-Age=0;/)
})

test('GET /auth/session signed in names the account, the relay, the client and the profile, with no-store and no CORS header', LIMIT, async () => {
  const done = await signIn(h, h.op.person({ name: 'Ada L', email: 'ada@x.test', preferred_username: 'ada', picture: 'http://plain.example/p.png' }))
  const res = await get(h, '/session', { cookies: { [SESSION]: done.session } })
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.headers.get('access-control-allow-origin'), null)
  assert.deepEqual(await res.json(), {
    signedIn: true,
    account: { issuer: h.op.issuer, sub: done.who.sub },
    relay: h.relay.base,
    client: 'code-web',
    profile: { name: 'Ada L', email: 'ada@x.test', login: 'ada', picture: null },
  })
  assert.match(cookiesOf(res)[SESSION].raw, /Max-Age=\d{7};/)
})

test('an email is shown only when it is verified', LIMIT, async () => {
  const done = await signIn(h, h.op.person({ email_verified: false }))
  const body = await (await get(h, '/session', { cookies: { [SESSION]: done.session } })).json()
  assert.equal(body.profile.email, null)
})

test('GET /auth/machines is the relay\'s GET /v1/machines, its body passed as it came; the cookie is never forwarded', LIMIT, async () => {
  const done = await signIn(h)
  const res = await get(h, '/machines', { cookies: { [SESSION]: done.session } })
  assert.equal(res.status, 200)
  assert.equal(await res.text(), '{"machines":[{"id":"m1","name":"studio"}]}')
  const seen = h.relay.seen.at(-1)
  assert.equal(seen.path, '/v1/machines')
  assert.match(seen.headers.authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/)
  assert.equal(seen.headers.cookie, undefined)
  const refresh = h.op.refreshes().at(-1)
  assert.equal(refresh.resource, h.relay.base)
})

test('the relay\'s refusal is 502 {"error":"relay"}; the relay out of reach is 503 {"error":"unavailable"}', LIMIT, async () => {
  const done = await signIn(h)
  const cookies = { [SESSION]: done.session }
  h.relay.answers['/v1/machines'] = { status: 500, body: '{}' }
  const refused = await get(h, '/machines', { cookies })
  assert.equal(refused.status, 502)
  assert.deepEqual(await refused.json(), { error: 'relay' })
  h.relay.answers['/v1/machines'] = 'drop'
  const gone = await get(h, '/machines', { cookies })
  assert.equal(gone.status, 503)
  assert.deepEqual(await gone.json(), { error: 'unavailable' })
  delete h.relay.answers['/v1/machines']
})

test('no session answers 401 {"error":"signed_out"} and clears the cookie', LIMIT, async () => {
  for (const path of ['/machines', '/log']) {
    const res = await get(h, path, { cookies: { [SESSION]: 'y'.repeat(43) } })
    assert.equal(res.status, 401)
    assert.deepEqual(await res.json(), { error: 'signed_out' })
    assert.match(cookiesOf(res)[SESSION].raw, /Max-Age=0;/)
  }
})

test('GET /auth/log?after=<seq> is the relay\'s GET /v1/log, its body as it came; an after that is not a number is 400', LIMIT, async () => {
  const done = await signIn(h)
  const cookies = { [SESSION]: done.session }
  const res = await get(h, '/log?after=7', { cookies })
  assert.equal(res.status, 200)
  assert.equal(await res.text(), '{"seq":0,"entries":[]}')
  assert.equal(h.relay.seen.at(-1).query, '?after=7')
  const bad = await get(h, '/log?after=x', { cookies })
  assert.equal(bad.status, 400)
  assert.deepEqual(await bad.json(), { error: 'malformed' })
})

test('POST /auth/ticket answers the relay\'s ticket, the SHA-256 of the token it was asked with, and the token\'s exp', LIMIT, async () => {
  const done = await signIn(h)
  const res = await post(h, '/ticket', { purpose: 'connect', device: DEVICE }, done.session)
  assert.equal(res.status, 200)
  const body = await res.json()
  const seen = h.relay.seen.at(-1)
  assert.equal(seen.path, '/v1/ticket')
  assert.deepEqual(JSON.parse(seen.body), { purpose: 'connect', device: DEVICE })
  assert.equal(seen.headers.origin, h.origin)
  assert.equal(seen.headers.cookie, undefined)
  const token = seen.headers.authorization.replace('Bearer ', '')
  assert.equal(body.tokenDigest, createHash('sha256').update(token).digest('base64url'))
  assert.equal(body.expiresIn, 30)
  assert.equal(body.deadline, JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).exp)
  assert.match(body.ticket, /^[A-Za-z0-9_-]+$/)
})

test('a ticket asked with anything else, or over 1 KiB, is 400 {"error":"malformed"}', LIMIT, async () => {
  const done = await signIn(h)
  const asked = h.relay.seen.length
  for (const value of [{ purpose: 'connect' }, { purpose: 'enroll', extra: 1 }, { purpose: 'connect', device: 'A'.repeat(32) }, { purpose: 'enroll', pad: 'x'.repeat(1100) }]) {
    const res = await post(h, '/ticket', value, done.session)
    assert.equal(res.status, 400, JSON.stringify(value).slice(0, 60))
    assert.deepEqual(await res.json(), { error: 'malformed' })
  }
  assert.equal(h.relay.seen.length, asked)
})

test('the relay\'s 403 (a machine the log does not hold) is 403 {"error":"untrusted"}', LIMIT, async () => {
  const done = await signIn(h)
  h.relay.answers['/v1/ticket'] = { status: 403, body: '{"error":"untrusted"}' }
  const res = await post(h, '/ticket', { purpose: 'enroll' }, done.session)
  delete h.relay.answers['/v1/ticket']
  assert.equal(res.status, 403)
  assert.deepEqual(await res.json(), { error: 'untrusted' })
})

test('POST /auth/keep asks the relay\'s POST /v1/renew for the page\'s device and answers its deadline', LIMIT, async () => {
  const done = await signIn(h)
  const res = await post(h, '/keep', { device: DEVICE }, done.session)
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { deadline: 1900000000 })
  const seen = h.relay.seen.at(-1)
  assert.equal(seen.path, '/v1/renew')
  assert.deepEqual(JSON.parse(seen.body), { device: DEVICE })
  assert.equal(seen.headers.cookie, undefined)
})

test('a POST without Sec-Fetch-Site same-origin (or the page\'s Origin) and X-Localix-Code: 1 is 403 {"error":"cross_site"} and changes nothing', LIMIT, async () => {
  const done = await signIn(h)
  const asked = h.relay.seen.length
  const revoked = h.op.revoked.length
  const wrong = [
    { 'sec-fetch-site': 'same-origin' },
    { 'sec-fetch-site': 'cross-site', 'x-localix-code': '1' },
    { 'sec-fetch-site': 'same-site', 'x-localix-code': '1' },
    { origin: 'https://evil.example', 'x-localix-code': '1' },
    { 'x-localix-code': '1' },
  ]
  for (const headers of wrong) {
    for (const [path, value] of [['/ticket', { purpose: 'enroll' }], ['/keep', { device: DEVICE }], ['/signout', undefined]]) {
      const res = await post(h, path, value, done.session, { 'content-type': 'application/json', ...headers })
      assert.equal(res.status, 403, `${path} ${JSON.stringify(headers)}`)
      assert.deepEqual(await res.json(), { error: 'cross_site' })
    }
  }
  assert.equal(h.relay.seen.length, asked)
  assert.equal(h.op.revoked.length, revoked)
  const old = await post(h, '/keep', { device: DEVICE }, done.session, { origin: h.origin, 'x-localix-code': '1' })
  assert.equal(old.status, 200)
  assert.equal((await get(h, '/session', { cookies: { [SESSION]: done.session } }).then((r) => r.json())).signedIn, true)
})

test('a path outside the table is 404', LIMIT, async () => {
  assert.equal((await get(h, '/nothing')).status, 404)
  assert.equal((await request(h, 'GET', `${h.root}/other`)).status, 404)
  assert.equal((await request(h, 'GET', '/ticket', { headers: PAGE })).status, 405)
})

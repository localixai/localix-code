// docs/SESSION.md, "What the page asks": who is signed in, the relay's three reads passed as they
// came, the ticket and the renewal, and the same-origin check of every change. The relay is the
// same process's, reached in the process, so the cookie cannot leave the service and the relay
// cannot be out of reach: a machine links to it here and the page reads what the relay itself
// answers; what the relay is not asked is seen as no relay token refreshed for a fresh session.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { device, link, nextJson } from '../lib/relay.mjs'
import { LIMIT, PAGE, SESSION, cookiesOf, dialPage, get, post, relayToken, request, signIn, startSession } from '../lib/session.mjs'
import { trust } from '../lib/trust.mjs'

const h = await startSession()
const DEVICE = 'a'.repeat(32)
const now = () => Math.floor(Date.now() / 1000)

// The relay's own answer at `path` for `who`'s account, with a page's token.
const atRelay = (who, path) => fetch(`${h.relay.base}${path}`, { headers: { authorization: `Bearer ${relayToken(h, who, 'code-web')}` } })

// Runs `body` while the issuer's relay tokens carry another audience, which the relay refuses.
async function refusedByRelay(body) {
  h.op.audience = 'https://elsewhere.example/relay'
  try {
    return await body()
  } finally {
    h.op.audience = null
  }
}

// A machine of a fresh account linked, the account signed in, and a page's key in its log.
async function linked() {
  const who = h.op.person()
  const machine = device()
  const ws = await link(h.env, relayToken(h, who), machine)
  const page = device()
  await trust(h.env, relayToken(h, who), page)
  return { who, machine, ws, page, session: (await signIn(h, who)).session }
}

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

test('GET /auth/machines is the relay\'s GET /v1/machines, its body passed as it came', LIMIT, async () => {
  const { who, machine, ws, session } = await linked()
  const res = await get(h, '/machines', { cookies: { [SESSION]: session } })
  assert.equal(res.status, 200)
  const body = await res.text()
  assert.equal(body, await (await atRelay(who, '/v1/machines')).text())
  assert.deepEqual(JSON.parse(body).map((m) => m.device), [machine.id])
  const refresh = h.op.refreshes().at(-1)
  assert.equal(refresh.resource, h.relay.base)
  ws.destroy()
})

test('the relay\'s refusal is 502 {"error":"relay"}', LIMIT, async () => {
  const refused = await refusedByRelay(async () => get(h, '/machines', { cookies: { [SESSION]: (await signIn(h)).session } }))
  assert.equal(refused.status, 502)
  assert.equal((await refused.json()).error, 'relay')
})

test('no session answers 401 {"error":"signed_out"} and clears the cookie', LIMIT, async () => {
  for (const path of ['/machines', '/log']) {
    const res = await get(h, path, { cookies: { [SESSION]: 'y'.repeat(43) } })
    assert.equal(res.status, 401)
    assert.equal((await res.json()).error, 'signed_out')
    assert.match(cookiesOf(res)[SESSION].raw, /Max-Age=0;/)
  }
})

test('GET /auth/log?after=<seq> is the relay\'s GET /v1/log, its body as it came; an after that is not a number is 400', LIMIT, async () => {
  const { who, ws, session } = await linked()
  const cookies = { [SESSION]: session }
  for (const after of [0, 1, 7]) {
    const res = await get(h, `/log?after=${after}`, { cookies })
    assert.equal(res.status, 200)
    assert.equal(await res.text(), await (await atRelay(who, `/v1/log?after=${after}`)).text(), `after=${after}`)
  }
  assert.equal((await (await get(h, '/log?after=0', { cookies })).json()).entries.length, 2)
  const bad = await get(h, '/log?after=x', { cookies })
  assert.equal(bad.status, 400)
  assert.equal((await bad.json()).error, 'malformed')
  ws.destroy()
})

test('POST /auth/ticket answers the relay\'s ticket, the SHA-256 of the token it was asked with, and the token\'s exp: the ticket opens the machine from the page\'s origin, proven over that digest', LIMIT, async () => {
  const { machine, ws, page, session } = await linked()
  const res = await post(h, '/ticket', { purpose: 'connect', device: machine.id }, session)
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.expiresIn, 30)
  assert.match(body.ticket, /^[A-Za-z0-9_-]+$/)
  assert.match(body.tokenDigest, /^[A-Za-z0-9_-]{43}$/)
  assert.ok(Math.abs(body.deadline - (now() + h.op.life)) <= 5, `deadline ${body.deadline}`)
  const r = await dialPage(h, machine.id, body, page)
  assert.equal(r.status, 101)
  const open = await nextJson(ws)
  assert.equal(open.open.length, 32, `the machine is told to dial: ${JSON.stringify(open)}`)
  r.socket.destroy()
  ws.destroy()
})

test('a ticket asked with anything else, or over 1 KiB, is 400 {"error":"malformed"}', LIMIT, async () => {
  const done = await signIn(h)
  const asked = h.op.refreshes().length
  for (const value of [{ purpose: 'connect' }, { purpose: 'enroll', extra: 1 }, { purpose: 'connect', device: 'A'.repeat(32) }, { purpose: 'enroll', pad: 'x'.repeat(1100) }]) {
    const res = await post(h, '/ticket', value, done.session)
    assert.equal(res.status, 400, JSON.stringify(value).slice(0, 60))
    assert.equal((await res.json()).error, 'malformed')
  }
  assert.equal(h.op.refreshes().length, asked)
})

test('the relay\'s 403 (a machine the log does not hold) is 403 {"error":"untrusted"}', LIMIT, async () => {
  const { ws, session } = await linked()
  const res = await post(h, '/ticket', { purpose: 'connect', device: device().id }, session)
  assert.equal(res.status, 403)
  assert.equal((await res.json()).error, 'untrusted')
  ws.destroy()
})

test('POST /auth/keep asks the relay\'s POST /v1/renew for the page\'s device and answers its deadline', LIMIT, async () => {
  // Tokens that end within keep's five minutes, so each keep takes a fresh one.
  h.op.life = 200
  try {
    const { machine, ws, page, session } = await linked()
    const ticket = await (await post(h, '/ticket', { purpose: 'connect', device: machine.id }, session)).json()
    const r = await dialPage(h, machine.id, ticket, page)
    assert.equal(r.status, 101)
    await nextJson(ws)
    await new Promise((done) => setTimeout(done, 1100))
    const res = await post(h, '/keep', { device: page.id }, session)
    assert.equal(res.status, 200)
    const { deadline } = await res.json()
    assert.ok(deadline > ticket.deadline, `the deadline ${deadline} moved past ${ticket.deadline}`)
    assert.ok(Math.abs(deadline - (now() + 200)) <= 5, `deadline ${deadline}`)
    r.socket.destroy()
    ws.destroy()
  } finally {
    h.op.life = 3600
  }
})

test('a POST without Sec-Fetch-Site same-origin (or the page\'s Origin) and X-Localix-Code: 1 is 403 {"error":"cross_site"} and changes nothing', LIMIT, async () => {
  const done = await signIn(h)
  const asked = h.op.refreshes().length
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
      assert.equal((await res.json()).error, 'cross_site')
    }
  }
  assert.equal(h.op.refreshes().length, asked)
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

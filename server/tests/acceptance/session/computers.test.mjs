// docs/SESSION.md, "What the page asks": the account's computers through the service, the
// relay's `GET /v1/computers` passed as it came and `DELETE /v1/computers/<device>` asked with the
// account's token (`204`, `409 linked`, any other refusal `502 relay`); a `DELETE` is a change and
// passes the same-origin check first. The relay is the same process's, reached in the process:
// a machine links to it here and the page reads what the relay itself answers; what the relay is
// not asked is seen as no relay token refreshed for a fresh session.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { device, link } from '../lib/relay.mjs'
import { LIMIT, PAGE, SESSION, cookiesOf, get, relayToken, request, signIn, startSession } from '../lib/session.mjs'

const h = await startSession()

const listed = (session) => get(h, '/computers', { cookies: { [SESSION]: session } })
const forget = (session, device, headers = PAGE) =>
  request(h, 'DELETE', `/computers/${device}`, { cookies: { [SESSION]: session }, headers })

// The relay's own `GET /v1/computers` for `who`'s account, with a page's token.
const atRelay = (who) => fetch(`${h.relay.base}/v1/computers`, { headers: { authorization: `Bearer ${relayToken(h, who, 'code-web')}` } })

// The ids of the computers the page is listed for `session`.
const ids = async (session) => (await (await listed(session)).json()).map((c) => c.device)

// A computer of `who`'s account that linked once and is away now.
async function away(who) {
  const machine = device()
  const ws = await link(h.env, relayToken(h, who), machine)
  ws.destroy()
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const rows = await (await atRelay(who)).json()
    if (rows.some((r) => r.device === machine.id && r.online === false)) return machine
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error(`${machine.id} never went away`)
}

// Runs `body` while the issuer's relay tokens carry another audience, which the relay refuses.
async function refusedByRelay(body) {
  h.op.audience = 'https://elsewhere.example/relay'
  try {
    return await body()
  } finally {
    h.op.audience = null
  }
}

test("GET /auth/computers is the relay's GET /v1/computers, its body passed as it came with no-store", LIMIT, async () => {
  const who = h.op.person()
  const machine = device()
  const ws = await link(h.env, relayToken(h, who), machine)
  const done = await signIn(h, who)
  const res = await listed(done.session)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const body = await res.text()
  assert.equal(body, await (await atRelay(who)).text())
  assert.deepEqual(JSON.parse(body).map((c) => c.device), [machine.id])
  ws.destroy()
})

test("GET /auth/computers answers the relay's refusal as 502 {\"error\":\"relay\"}", LIMIT, async () => {
  const res = await refusedByRelay(async () => listed((await signIn(h)).session))
  assert.equal(res.status, 502)
  assert.equal((await res.json()).error, 'relay')
})

test("DELETE /auth/computers/<device> asks the relay's DELETE /v1/computers/<device> and answers 204 once the computer is off the list", LIMIT, async () => {
  const who = h.op.person()
  const machine = await away(who)
  const done = await signIn(h, who)
  assert.deepEqual(await ids(done.session), [machine.id])
  const res = await forget(done.session, machine.id)
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await ids(done.session), [])
  assert.deepEqual(await (await atRelay(who)).json(), [])
})

test('the relay\'s 409 (the computer holds its link) is 409 {"error":"linked"}, any other refusal 502 {"error":"relay"}', LIMIT, async () => {
  const who = h.op.person()
  const machine = device()
  const ws = await link(h.env, relayToken(h, who), machine)
  const done = await signIn(h, who)
  const linked = await forget(done.session, machine.id)
  assert.equal(linked.status, 409)
  assert.equal((await linked.json()).error, 'linked')
  assert.deepEqual(await ids(done.session), [machine.id])
  ws.destroy()
  const refused = await refusedByRelay(async () => forget((await signIn(h, who)).session, machine.id))
  assert.equal(refused.status, 502)
  assert.equal((await refused.json()).error, 'relay')
})

test('a <device> that is not 32 lowercase hex is outside the table, 404', LIMIT, async () => {
  const done = await signIn(h)
  const asked = h.op.refreshes().length
  for (const device of ['B'.repeat(32), 'b'.repeat(31), 'nope']) {
    assert.equal((await forget(done.session, device)).status, 404, device)
  }
  assert.equal(h.op.refreshes().length, asked)
})

test('a DELETE without Sec-Fetch-Site same-origin (or the page\'s Origin) and X-Localix-Code: 1 is 403 {"error":"cross_site"} and asks the relay nothing', LIMIT, async () => {
  const who = h.op.person()
  const machine = await away(who)
  const done = await signIn(h, who)
  const asked = h.op.refreshes().length
  for (const headers of [{ 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'cross-site', 'x-localix-code': '1' }, { origin: 'https://evil.example', 'x-localix-code': '1' }, {}]) {
    const res = await forget(done.session, machine.id, headers)
    assert.equal(res.status, 403, JSON.stringify(headers))
    assert.equal((await res.json()).error, 'cross_site')
  }
  assert.equal(h.op.refreshes().length, asked)
  assert.deepEqual((await (await atRelay(who)).json()).map((c) => c.device), [machine.id])
})

test('no session answers both 401 {"error":"signed_out"} and clears the cookie', LIMIT, async () => {
  for (const res of [await listed('y'.repeat(43)), await forget('y'.repeat(43), 'b'.repeat(32))]) {
    assert.equal(res.status, 401)
    assert.equal((await res.json()).error, 'signed_out')
    assert.match(cookiesOf(res)[SESSION].raw, /Max-Age=0;/)
  }
})

// docs/SESSION.md, "What the page asks": the account's computers through the service, the
// relay's `GET /v1/computers` passed as it came and `DELETE /v1/computers/<device>` asked with the
// account's token (`204`, `409 linked`, any other refusal `502 relay`); a `DELETE` is a change and
// passes the same-origin check first; the cookie never leaves the service.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIMIT, PAGE, SESSION, cookiesOf, get, request, signIn, startSession } from '../lib/session.mjs'

const h = await startSession()
const DEVICE = 'b'.repeat(32)
const LIST = '[{"device":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","name":"studio","online":false}]'

const forget = (session, device = DEVICE, headers = PAGE) =>
  request(h, 'DELETE', `/computers/${device}`, { cookies: { [SESSION]: session }, headers })

test("GET /auth/computers is the relay's GET /v1/computers, its body passed as it came with no-store; the cookie is never forwarded", LIMIT, async () => {
  const done = await signIn(h)
  h.relay.answers['/v1/computers'] = { status: 200, body: LIST }
  const res = await get(h, '/computers', { cookies: { [SESSION]: done.session } })
  delete h.relay.answers['/v1/computers']
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(await res.text(), LIST)
  const seen = h.relay.seen.at(-1)
  assert.deepEqual([seen.method, seen.path], ['GET', '/v1/computers'])
  assert.match(seen.headers.authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/)
  assert.equal(seen.headers.cookie, undefined)
})

test("GET /auth/computers answers the relay's refusal as 502 {\"error\":\"relay\"}", LIMIT, async () => {
  const done = await signIn(h)
  h.relay.answers['/v1/computers'] = { status: 401, body: '' }
  const res = await get(h, '/computers', { cookies: { [SESSION]: done.session } })
  delete h.relay.answers['/v1/computers']
  assert.equal(res.status, 502)
  assert.deepEqual(await res.json(), { error: 'relay' })
})

test("DELETE /auth/computers/<device> asks the relay's DELETE /v1/computers/<device> and answers 204 once the computer is off the list", LIMIT, async () => {
  const done = await signIn(h)
  h.relay.answers[`/v1/computers/${DEVICE}`] = { status: 204, body: '' }
  const res = await forget(done.session)
  delete h.relay.answers[`/v1/computers/${DEVICE}`]
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const seen = h.relay.seen.at(-1)
  assert.deepEqual([seen.method, seen.path], ['DELETE', `/v1/computers/${DEVICE}`])
  assert.match(seen.headers.authorization, /^Bearer /)
  assert.equal(seen.headers.cookie, undefined)
})

test('the relay\'s 409 (the computer holds its link) is 409 {"error":"linked"}, any other refusal 502 {"error":"relay"}', LIMIT, async () => {
  const done = await signIn(h)
  const at = `/v1/computers/${DEVICE}`
  h.relay.answers[at] = { status: 409, body: '' }
  const linked = await forget(done.session)
  assert.equal(linked.status, 409)
  assert.deepEqual(await linked.json(), { error: 'linked' })
  h.relay.answers[at] = { status: 401, body: '' }
  const refused = await forget(done.session)
  delete h.relay.answers[at]
  assert.equal(refused.status, 502)
  assert.deepEqual(await refused.json(), { error: 'relay' })
})

test('a <device> that is not 32 lowercase hex is outside the table, 404', LIMIT, async () => {
  const done = await signIn(h)
  const asked = h.relay.seen.length
  for (const device of ['B'.repeat(32), 'b'.repeat(31), 'nope']) {
    assert.equal((await forget(done.session, device)).status, 404, device)
  }
  assert.equal(h.relay.seen.length, asked)
})

test('a DELETE without Sec-Fetch-Site same-origin (or the page\'s Origin) and X-Localix-Code: 1 is 403 {"error":"cross_site"} and asks the relay nothing', LIMIT, async () => {
  const done = await signIn(h)
  const asked = h.relay.seen.length
  for (const headers of [{ 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'cross-site', 'x-localix-code': '1' }, { origin: 'https://evil.example', 'x-localix-code': '1' }, {}]) {
    const res = await forget(done.session, DEVICE, headers)
    assert.equal(res.status, 403, JSON.stringify(headers))
    assert.deepEqual(await res.json(), { error: 'cross_site' })
  }
  assert.equal(h.relay.seen.length, asked)
})

test('no session answers both 401 {"error":"signed_out"} and clears the cookie', LIMIT, async () => {
  for (const res of [await get(h, '/computers', { cookies: { [SESSION]: 'y'.repeat(43) } }), await forget('y'.repeat(43))]) {
    assert.equal(res.status, 401)
    assert.deepEqual(await res.json(), { error: 'signed_out' })
    assert.match(cookiesOf(res)[SESSION].raw, /Max-Age=0;/)
  }
})

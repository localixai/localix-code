// relay computers (docs/RELAY.md, "Computers"): a row per machine that outlives its link, upserted
// from the hello with remote access on when a link opens and left with its `seen` when it ends;
// `GET /v1/computers` lists every row of the account, online with `noise` and `since` while the
// link is held; a machine known by its token's grant says its remote access is off or on (`PUT
// /v1/machines/self`) or that it left (`DELETE`); a person takes a computer off the list (`DELETE
// /v1/computers/<device>`, `409` while it is linked); past `machines_per_account` rows the one away
// longest gives way. And the log line of a refused token (docs/RELAY.md, "What the relay sees and
// logs").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { LIMIT, useRelay, device, link, accountLink, hello, computers, call, machines, APP_PAGE, PAGE } from '../lib/relay.mjs'
import { person } from '../lib/issuer.mjs'

const env = useRelay({ pages: true })
const small = useRelay({ limits: { machines_per_account: 2 } })
const gid = () => `grant-${randomBytes(6).toString('hex')}`
const remote = (value) => JSON.stringify({ remote: value })

// The row of `dev` once its `online` is `online`.
async function rowOf(e, token, dev, online) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const row = (await computers(e, token)).json.find((r) => r.device === dev.id)
    if (row && row.online === online) return row
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error(`${dev.id} never had online ${online}`)
}

test('relay computers: a link that opens upserts its row from the hello with remote on, online with its noise and since, for its own account alone', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const stranger = (await e.token()).access
  const machine = device()
  const noise = randomBytes(32)
  const before = Math.floor(Date.now() / 1000)
  const ws = await accountLink(e, access, machine, hello('desk', { noise, admission: 'account', platform: 'macos' }))
  const res = await computers(e, access)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.headers.get('content-type'), 'application/json')
  const [row] = res.json
  assert.deepEqual(Object.keys(row).sort(), ['admission', 'device', 'hostname', 'name', 'noise', 'online', 'platform', 'remote', 'seen', 'since', 'version'])
  assert.deepEqual({ ...row, seen: 0, since: 0 }, { device: machine.id, name: 'desk', hostname: 'desk.local', platform: 'macos', version: '0.9.0', admission: 'account', remote: true, online: true, seen: 0, noise: noise.toString('base64url'), since: 0 })
  assert.ok(row.seen >= before && row.since >= before)
  assert.deepEqual((await computers(e, stranger)).json, [])
  ws.destroy()
})

test('relay computers: a link that ends leaves its row, offline with seen set and no noise or since; a machine that said nothing has platform null and admission log', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const ws = await link(e, access, machine)
  ws.destroy()
  const row = await rowOf(e, access, machine, false)
  assert.equal(row.noise, undefined)
  assert.equal(row.since, undefined)
  assert.equal(row.platform, null)
  assert.equal(row.admission, 'log')
  assert.equal(row.remote, true)
  assert.ok(row.seen > 0)
})

test("relay computers: PUT /v1/machines/self says remote access is off or on, 204; 404 with no row of the token's grant, 400 for another body, 401 for a page's token", LIMIT, async () => {
  const e = await env()
  const user = person()
  const grant = gid()
  const { access } = await e.token(user, { gid: grant })
  const machine = device()
  const ws = await accountLink(e, access, machine)
  assert.equal((await call(e, 'PUT', '/v1/machines/self', { token: access, body: remote(false) })).status, 204)
  assert.equal((await rowOf(e, access, machine, true)).remote, false)
  assert.equal((await call(e, 'PUT', '/v1/machines/self', { token: access, body: remote(true) })).status, 204)
  assert.equal((await rowOf(e, access, machine, true)).remote, true)
  const other = (await e.token(user, { gid: gid() })).access
  assert.equal((await call(e, 'PUT', '/v1/machines/self', { token: other, body: remote(false) })).status, 404)
  const none = (await e.token(user)).access
  assert.equal((await call(e, 'PUT', '/v1/machines/self', { token: none, body: remote(false) })).status, 404)
  for (const body of ['{"remote":"off"}', '{"remote":false,"more":1}', '{}', 'nope']) {
    assert.equal((await call(e, 'PUT', '/v1/machines/self', { token: access, body })).status, 400, body)
  }
  const page = await e.pageToken(user)
  assert.equal((await call(e, 'PUT', '/v1/machines/self', { token: page, body: remote(false) })).status, 401)
  assert.equal((await call(e, 'PUT', '/v1/machines/self', { body: remote(false) })).status, 401)
  ws.destroy()
})

test("relay computers: a link that ends after remote access was turned off keeps its row off; one that opens again turns it on", LIMIT, async () => {
  const e = await env()
  const grant = gid()
  const { access } = await e.token(person(), { gid: grant })
  const machine = device()
  const ws = await accountLink(e, access, machine)
  assert.equal((await call(e, 'PUT', '/v1/machines/self', { token: access, body: remote(false) })).status, 204)
  ws.destroy()
  assert.equal((await rowOf(e, access, machine, false)).remote, false)
  const again = await accountLink(e, access, machine)
  assert.equal((await rowOf(e, access, machine, true)).remote, true)
  again.destroy()
})

test("relay computers: DELETE /v1/machines/self takes the row of the token's grant, 204, also when there was none", LIMIT, async () => {
  const e = await env()
  const user = person()
  const grant = gid()
  const { access } = await e.token(user, { gid: grant })
  const keep = (await e.token(user, { gid: gid() })).access
  const [machine, other] = [device(), device()]
  const ws = await accountLink(e, access, machine)
  const otherWs = await accountLink(e, keep, other)
  ws.destroy()
  await rowOf(e, access, machine, false)
  assert.equal((await call(e, 'DELETE', '/v1/machines/self', { token: access })).status, 204)
  assert.deepEqual((await computers(e, access)).json.map((r) => r.device), [other.id])
  assert.equal((await call(e, 'DELETE', '/v1/machines/self', { token: access })).status, 204)
  assert.equal((await call(e, 'DELETE', '/v1/machines/self', {})).status, 401)
  otherWs.destroy()
})

test('relay computers: DELETE /v1/computers/<device> is 409 while its link is held and 204 after, the row gone; a page may take one off', LIMIT, async () => {
  const e = await env()
  const user = person()
  const { access } = await e.token(user)
  const [machine, second] = [device(), device()]
  const ws = await accountLink(e, access, machine)
  const secondWs = await accountLink(e, access, second)
  assert.equal((await call(e, 'DELETE', `/v1/computers/${machine.id}`, { token: access })).status, 409)
  ws.destroy()
  secondWs.destroy()
  await rowOf(e, access, machine, false)
  await rowOf(e, access, second, false)
  assert.equal((await call(e, 'DELETE', `/v1/computers/${machine.id}`, { token: access })).status, 204)
  assert.equal((await call(e, 'DELETE', `/v1/computers/${machine.id}`, { token: access })).status, 204)
  const page = await e.pageToken(user)
  assert.equal((await call(e, 'DELETE', `/v1/computers/${second.id}`, { token: page })).status, 204)
  assert.deepEqual((await computers(e, access)).json, [])
  assert.equal((await call(e, 'DELETE', '/v1/computers/not-an-id', { token: access })).status, 404)
  assert.equal((await call(e, 'DELETE', `/v1/computers/${second.id}`, {})).status, 401)
})

test('relay computers: past machines_per_account rows, the row away longest gives way to a new machine', LIMIT, async () => {
  const e = await small()
  const { access } = await e.token()
  const [first, second, third] = [device(), device(), device()]
  const a = await accountLink(e, access, first)
  a.destroy()
  await rowOf(e, access, first, false)
  // `seen` is in seconds: the second row must be seen later than the first.
  await new Promise((r) => setTimeout(r, 1100))
  const b = await accountLink(e, access, second)
  b.destroy()
  await rowOf(e, access, second, false)
  const c = await accountLink(e, access, third)
  assert.deepEqual((await computers(e, access)).json.map((r) => r.device).sort(), [second.id, third.id].sort())
  c.destroy()
})

test('relay: a bearer token refused names the endpoint, the reason, the client it was issued to and the device of its grant, never the token', LIMIT, async () => {
  const e = await env()
  const grant = gid()
  const { access, plain } = await e.token(person(), { gid: grant })
  const machine = device()
  const ws = await accountLink(e, access, machine)
  // `plain` is signed by the issuer for its own audience: refused, its claims still read.
  assert.equal((await machines(e, plain)).status, 401)
  let line = ''
  for (let attempt = 0; attempt < 100 && !line; attempt += 1) {
    line = e.relay.output().split('\n').find((l) => l.includes('a bearer token was refused') && l.includes(machine.id.slice(0, 8))) ?? ''
    if (!line) await new Promise((r) => setTimeout(r, 20))
  }
  assert.match(line, /WARN/)
  assert.match(line, /endpoint="?machines"?/)
  assert.match(line, /refusal="?audience"?/)
  assert.match(line, /client="?localixd"?/)
  assert.ok(!e.relay.output().includes(plain), 'the log names the token')
  assert.ok(!e.relay.output().includes(grant), 'the log names the grant')
  ws.destroy()
})

test("relay computers: the app's own page reads and edits the list with its own token from its origin, a preflight allowing PUT and DELETE; another client's origin is 403", LIMIT, async () => {
  const e = await env()
  const user = person()
  const { access } = await e.token(user)
  const machine = device()
  const ws = await accountLink(e, access, machine)
  ws.destroy()
  await rowOf(e, access, machine, false)
  const app = await e.appToken(user)
  const read = await call(e, 'GET', '/v1/computers', { token: app, origin: APP_PAGE })
  assert.equal(read.status, 200)
  assert.equal(read.headers.get('access-control-allow-origin'), APP_PAGE)
  assert.deepEqual(read.json.map((r) => r.device), [machine.id])
  const preflight = await fetch(`${e.origin}/v1/computers/${machine.id}`, {
    method: 'OPTIONS',
    headers: { origin: APP_PAGE, 'access-control-request-method': 'DELETE', 'access-control-request-headers': 'authorization' },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'GET, POST, PUT, DELETE')
  assert.equal(preflight.headers.get('access-control-allow-origin'), APP_PAGE)
  assert.equal((await call(e, 'GET', '/v1/computers', { token: app, origin: PAGE })).status, 403)
  const gone = await call(e, 'DELETE', `/v1/computers/${machine.id}`, { token: app, origin: APP_PAGE })
  assert.equal(gone.status, 204)
  assert.equal(gone.headers.get('access-control-allow-origin'), APP_PAGE)
  assert.deepEqual((await computers(e, access)).json, [])
})

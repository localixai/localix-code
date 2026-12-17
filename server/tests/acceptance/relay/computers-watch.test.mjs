// relay computers, watched (docs/RELAY.md, "Computers"): `GET /v1/computers` names its revision in
// `Revision`; `?wait=<revision>` answers at once on another revision, else is held until a link
// of the account opens or ends or `remote` is switched, or `304` with the same revision at
// `computers_wait` or at its token's end; another account's change never wakes it; past
// `computers_held` held requests, `429`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { LIMIT, useRelay, device, accountLink, call } from '../lib/relay.mjs'
import { person } from '../lib/issuer.mjs'

const env = useRelay({ timing: { computers_wait: 2 }, limits: { computers_held: 2 } })
const short = useRelay({ timing: { computers_wait: 30 }, ttl: { access_token: 3 } })
const remote = (value) => JSON.stringify({ remote: value })

// The list now, and its revision.
async function now(e, token) {
  const res = await call(e, 'GET', '/v1/computers', { token })
  assert.equal(res.status, 200)
  const revision = res.headers.get('revision')
  assert.match(revision, /^[0-9a-f]{16}$/)
  return { list: res.json, revision }
}

// A request held on `revision`, and whether it is answered yet.
function held(e, token, revision) {
  const state = { answered: false }
  state.answer = call(e, 'GET', `/v1/computers?wait=${revision}`, { token }).then((res) => {
    state.answered = true
    return res
  })
  return state
}

// Asserts `hold` is still held after a moment.
async function stillHeld(hold) {
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(hold.answered, false, 'the request was answered before the change')
}

test('relay computers watched: a wait on another revision is answered at once with the list and its revision', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const ws = await accountLink(e, access, device())
  const { list, revision } = await now(e, access)
  const started = Date.now()
  const res = await call(e, 'GET', '/v1/computers?wait=0000000000000000', { token: access })
  assert.ok(Date.now() - started < 1000)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('revision'), revision)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.deepEqual(res.json, list)
  for (const wait of ['', 'a-b']) assert.equal((await call(e, 'GET', `/v1/computers?wait=${wait}`, { token: access })).status, 400)
  ws.destroy()
})

test('relay computers watched: a request held on the revision is answered when a link of the account opens', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const { revision } = await now(e, access)
  const hold = held(e, access, revision)
  await stillHeld(hold)
  const machine = device()
  const ws = await accountLink(e, access, machine)
  const res = await hold.answer
  assert.equal(res.status, 200)
  assert.notEqual(res.headers.get('revision'), revision)
  assert.ok(res.json.some((r) => r.device === machine.id && r.online))
  ws.destroy()
})

test('relay computers watched: a request held on the revision is answered when a link of the account ends', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const ws = await accountLink(e, access, machine)
  const { revision } = await now(e, access)
  const hold = held(e, access, revision)
  await stillHeld(hold)
  ws.destroy()
  const res = await hold.answer
  assert.equal(res.status, 200)
  assert.equal(res.json.find((r) => r.device === machine.id).online, false)
})

test('relay computers watched: a request held on the revision is answered when remote is switched off, and again when on', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token(person(), { gid: `g-${randomBytes(4).toString('hex')}` })
  const ws = await accountLink(e, access, device())
  let { revision } = await now(e, access)
  for (const value of [false, true]) {
    const hold = held(e, access, revision)
    await stillHeld(hold)
    assert.equal((await call(e, 'PUT', '/v1/machines/self', { token: access, body: remote(value) })).status, 204)
    const res = await hold.answer
    assert.equal(res.status, 200)
    assert.equal(res.json[0].remote, value)
    revision = res.headers.get('revision')
  }
  ws.destroy()
})

test('relay computers watched: at computers_wait with nothing changed the answer is 304 with the same revision', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const { revision } = await now(e, access)
  const started = Date.now()
  const res = await call(e, 'GET', `/v1/computers?wait=${revision}`, { token: access })
  assert.equal(res.status, 304)
  assert.equal(res.headers.get('revision'), revision)
  assert.ok(Date.now() - started >= 1900, 'answered before the bound')
})

test("relay computers watched: another account's change does not wake it", LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const other = (await e.token()).access
  const { revision } = await now(e, access)
  const hold = held(e, access, revision)
  await stillHeld(hold)
  const ws = await accountLink(e, other, device())
  const res = await hold.answer
  assert.equal(res.status, 304)
  ws.destroy()
})

test('relay computers watched: past computers_held held requests of the account, one more is 429', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const { revision } = await now(e, access)
  const holds = [held(e, access, revision), held(e, access, revision)]
  await stillHeld(holds[1])
  assert.equal((await call(e, 'GET', `/v1/computers?wait=${revision}`, { token: access })).status, 429)
  assert.equal((await call(e, 'GET', `/v1/computers?wait=${revision}`, { token: (await e.token()).access })).status, 304)
  for (const hold of holds) assert.equal((await hold.answer).status, 304)
})

test("relay computers watched: a held request ends at its token's exp with 304", LIMIT, async () => {
  const e = await short()
  const { access } = await e.token()
  const { revision } = await now(e, access)
  const started = Date.now()
  const res = await call(e, 'GET', `/v1/computers?wait=${revision}`, { token: access })
  assert.equal(res.status, 304)
  assert.ok(Date.now() - started < 10000, 'held past the token')
})

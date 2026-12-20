// docs/SESSION.md + docs/RELAY.md in the unified `code-server`: a browser signs in; `/auth/*`
// calls the relay in-process (no HTTP hop, no CORS header on `/auth/*`); a ticket opens a page's
// WebSocket under `/relay/v1/connect/<device>`; and `POST /auth/signout` or `POST /auth/backchannel`
// immediately closes that WebSocket with `4401 token`.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { assertClosed, device, link, nextJson, SUBPROTOCOL } from '../lib/relay.mjs'
import { LIMIT, SESSION, dialPage, get, post, relayToken, signIn, startSession } from '../lib/session.mjs'
import { trust } from '../lib/trust.mjs'

const h = await startSession()

test('unified code-server: in-process reads, no CORS on /auth, ticket WS connect, and immediate signout revocation', LIMIT, async () => {
  const who = h.op.person()
  const machine = device()
  const machineLink = await link(h.env, relayToken(h, who), machine)
  const done = await signIn(h, who)
  const cookie = done.session

  const sess = await get(h, '/session', { cookies: { [SESSION]: cookie }, headers: { Origin: h.origin } })
  assert.equal(sess.status, 200)
  assert.equal(sess.headers.get('access-control-allow-origin'), null)

  const machines = await get(h, '/machines', { cookies: { [SESSION]: cookie } })
  assert.equal(machines.status, 200)
  assert.deepEqual((await machines.json()).map((m) => m.device), [machine.id])

  const page = device()
  await trust(h.env, relayToken(h, who), page)
  const asked = await post(h, '/ticket', { purpose: 'connect', device: machine.id }, cookie)
  assert.equal(asked.status, 200)
  const answer = await asked.json()
  assert.notEqual(answer.tokenDigest, createHash('sha256').update(cookie).digest('base64url'))

  const r = await dialPage(h, machine.id, answer, page)
  assert.equal(r.status, 101)
  assert.equal(r.headers['sec-websocket-protocol'], SUBPROTOCOL)

  const open = await nextJson(machineLink)
  assert.equal(open.open.length, 32, `the machine is told to dial: ${JSON.stringify(open)}`)

  const signout = await post(h, '/signout', undefined, cookie)
  assert.equal(signout.status, 204)
  await assertClosed(r.socket, 4401, 'token', 5000)
})

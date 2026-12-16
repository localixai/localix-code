// docs/SESSION.md with the real relay (docs/RELAY.md, "Pages"): session-server and relay-server
// as two processes against one stand-in provider. A browser signs in; the service reads the
// account's machines from the relay with the token it holds for it; a ticket it asks opens a
// page's socket at the relay, proven over the digest it answered, and the machine is told to
// dial. On both stores: each server's store is the run's.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { after, test } from 'node:test'
import { freePort } from '../lib/issuer.mjs'
import { startOidc } from '../lib/oidc.mjs'
import { device, link, nextJson, startRelay, SUBPROTOCOL } from '../lib/relay.mjs'
import { CLIENT, LIMIT, SESSION, get, post, signIn, startSession } from '../lib/session.mjs'
import { trust } from '../lib/trust.mjs'
import { dialWs } from '../lib/ws.mjs'

const secret = randomBytes(24).toString('hex')
const op = await startOidc({ client: CLIENT, secret })
const port = await freePort()
const relay = await startRelay({ issuer: op.issuer, port: await freePort(), pages: [{ client: CLIENT, origins: [`http://localhost:${port}`] }] })
after(() => relay.stop())
const h = await startSession({ provided: { op, secret }, relayBase: relay.origin, port })
const env = { relay, origin: relay.origin }

// A daemon's token for the relay, for the account of `who`.
const daemonToken = (who) => {
  const now = Math.floor(Date.now() / 1000)
  return op.mint({ sub: who.sub, aud: relay.origin, client_id: 'localixd', iat: now, exp: now + 600, jti: randomBytes(8).toString('hex') })
}

// The bytes a page signs for the relay, over the token's digest the service answered.
function proofOverDigest(challenge, digest) {
  const address = Buffer.from(relay.origin, 'utf8')
  const len = Buffer.alloc(2)
  len.writeUInt16BE(address.length, 0)
  return Buffer.concat([Buffer.from('localix-relay/1 proof', 'ascii'), Buffer.from([0]), len, address, challenge, Buffer.from(digest, 'base64url')])
}

test('the session service, signed in, reads the account\'s machines from the real relay and its ticket opens a page\'s socket there', LIMIT, async () => {
  const who = op.person()
  const machine = device()
  const machineLink = await link(env, daemonToken(who), machine)
  const done = await signIn(h, who)
  const cookie = done.session
  const machines = await get(h, '/machines', { cookies: { [SESSION]: cookie } })
  assert.equal(machines.status, 200)
  assert.deepEqual((await machines.json()).map((m) => m.device), [machine.id])

  const page = device()
  await trust(env, daemonToken(who), page)
  const asked = await post(h, '/ticket', { purpose: 'connect', device: machine.id }, cookie)
  assert.equal(asked.status, 200)
  const { ticket, tokenDigest } = await asked.json()
  const r = await dialWs(`${relay.url}/v1/connect/${machine.id}?ticket=${ticket}`, { headers: [['Origin', h.origin]] })
  assert.equal(r.status, 101)
  assert.equal(r.headers['sec-websocket-protocol'], SUBPROTOCOL)
  const challenge = Buffer.from(JSON.parse((await r.socket.next()).text).challenge, 'base64url')
  const sig = page.sign(proofOverDigest(challenge, tokenDigest))
  r.socket.sendText(JSON.stringify({ proof: { key: Buffer.from(page.publicKey).toString('base64url'), sig: sig.toString('base64url') } }))
  const open = await nextJson(machineLink)
  assert.equal(open.open.length, 32, `the machine is told to dial: ${JSON.stringify(open)}`)
  assert.notEqual(tokenDigest, createHash('sha256').update(cookie).digest('base64url'))
})

// relay admission: the subprotocol, the bearer access token for the relay's audience and the
// localixd client, and the proof of the device's Ed25519 key (docs/RELAY.md, "Admission").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIMIT, useRelay, device, proofMessage, proven, bearer, hello, link, machines, nextJson, assertClosed, SUBPROTOCOL } from '../lib/relay.mjs'
import { dialWs } from '../lib/ws.mjs'

const env = useRelay({ timing: { proof: 1 } })

// The interop vector of docs/RELAY.md, "Vectors": the relay's Rust tests and localixd hold the same bytes.
const VECTOR = {
  seed: Buffer.alloc(32, 1),
  challenge: Buffer.alloc(32, 2),
  origin: 'https://relay.example',
  token: 't.e.st',
  publicKey: '8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c',
  device: '34750f98bd59fcfc946da45aaabe933b',
  message:
    '6c6f63616c69782d72656c61792f312070726f6f6600001568747470733a2f2f72656c61792e6578616d706c65' +
    '0202020202020202020202020202020202020202020202020202020202020202' +
    '3ad70a1f1ee563223b83dc5b92d7f992d3e35eaad91079a3797c4135c1ca054c',
  signature:
    '7b4b9b744100453984d0bc94e83f809d01c39c5c680d4bdda785742bd5f6257246e6f8ac88d98de569485ceddc145970cef2115378d2ba501eb0b5ab5048d206',
}

test('relay: the interop vector signs to the recorded bytes with node:crypto', LIMIT, () => {
  const dev = device(VECTOR.seed)
  assert.equal(dev.publicKey.toString('hex'), VECTOR.publicKey)
  assert.equal(dev.id, VECTOR.device)
  const message = proofMessage(VECTOR.origin, VECTOR.challenge, VECTOR.token)
  assert.equal(message.toString('hex'), VECTOR.message)
  assert.equal(dev.sign(message).toString('hex'), VECTOR.signature)
})

test('relay: a request without the subprotocol, or not a WebSocket, is 426', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  for (const protocols of [[], ['localix-relay.v1'], ['chat']]) {
    const r = await dialWs(`${e.relay.url}/v1/link`, { headers: bearer(access), protocols })
    assert.equal(r.status, 426, `protocols ${JSON.stringify(protocols)} answered ${r.status}`)
  }
  const plain = await fetch(`${e.origin}/v1/link`, { headers: { authorization: `Bearer ${access}` } })
  assert.equal(plain.status, 426)
})

test('relay: its endpoints are under its address; a path outside it is 404', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  assert.equal((await machines(e, access)).status, 200, 'the machines under the address')
  const root = e.relay.root
  for (const path of ['/v1/machines', '/v1/log', '/relayx/v1/machines', '/']) {
    const res = await fetch(`${root}${path}`, { headers: { authorization: `Bearer ${access}` } })
    assert.equal(res.status, 404, `${path} answered ${res.status}`)
  }
  const outside = await dialWs(`${root.replace('http://', 'ws://')}/v1/link`, { headers: bearer(access) })
  assert.equal(outside.status, 404, `a link outside the address answered ${outside.status}`)
})

test('relay: a missing or refused bearer token is 401 before any upgrade', LIMIT, async () => {
  const e = await env()
  const { access, plain } = await e.token()
  const none = await dialWs(`${e.relay.url}/v1/link`)
  assert.equal(none.status, 401)
  assert.match(none.headers['www-authenticate'] ?? '', /^Bearer/)
  // A token of the issuer's own audience, a forged one and garbage are all refused alike.
  const [head, body] = access.split('.')
  for (const token of [plain, `${head}.${body}.AAAA`, 'not-a-token']) {
    const r = await dialWs(`${e.relay.url}/v1/connect/${'0'.repeat(32)}`, { headers: bearer(token) })
    assert.equal(r.status, 401, `a refused token was answered ${r.status}`)
    assert.match(r.headers['www-authenticate'] ?? '', /invalid_token/)
  }
  assert.equal((await machines(e, plain)).status, 401)
  assert.equal((await machines(e)).status, 401)
})

test('relay: an admitted socket gets the subprotocol and a 32-byte challenge first', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const r = await dialWs(`${e.relay.url}/v1/link`, { headers: bearer(access) })
  assert.equal(r.status, 101)
  assert.equal(r.headers['sec-websocket-protocol'], SUBPROTOCOL)
  const first = await nextJson(r.socket)
  assert.deepEqual(Object.keys(first), ['challenge'])
  assert.equal(Buffer.from(first.challenge, 'base64url').length, 32)
  r.socket.destroy()
})

test('relay: a proof over other bytes, another token or another origin closes 4403', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const other = (await e.token()).access
  const tampers = [
    (m) => Buffer.concat([m.subarray(0, -1), Buffer.from([m.at(-1) ^ 1])]),
    (m) => proofMessage(e.origin, m.subarray(m.length - 64, m.length - 32), other),
    (m) => proofMessage('https://relay.example', m.subarray(m.length - 64, m.length - 32), access),
  ]
  for (const tamper of tampers) {
    const ws = await proven(e, '/v1/link', access, device(), { tamper })
    await assertClosed(ws, 4403, 'proof')
  }
})

test('relay: a proof that does not come within the time closes 4403', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const r = await dialWs(`${e.relay.url}/v1/link`, { headers: bearer(access) })
  await nextJson(r.socket)
  await assertClosed(r.socket, 4403, 'proof', 5000)
})

test('relay: a proven link is listed for its account alone, with its hello', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const dev = device()
  const h = hello('studio')
  const ws = await link(e, access, dev, h)
  const mine = await machines(e, access)
  assert.equal(mine.status, 200)
  assert.equal(mine.headers.get('cache-control'), 'no-store')
  const m = mine.json.find((x) => x.device === dev.id)
  assert.deepEqual(Object.keys(m).sort(), ['device', 'hostname', 'name', 'noise', 'since', 'version'])
  const { admission: _admits, ...said } = h
  assert.deepEqual({ name: m.name, hostname: m.hostname, version: m.version, noise: m.noise }, said)
  assert.ok(Number.isInteger(m.since) && Math.abs(m.since - Date.now() / 1000) < 60, `since is ${m.since}`)
  const stranger = (await e.token()).access
  assert.deepEqual((await machines(e, stranger)).json, [])
  ws.destroy()
})

// relay streams: a client connects to its account's machine, the machine is told on its link and
// dials the stream, or a spare it offered is paired at once; bytes go both ways untouched; a
// machine outside the account's log is refused alike, another account's or one never seen, and
// one of the log not online is offline (docs/RELAY.md, "Endpoints", "Admission by the log").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { LIMIT, useRelay, device, proven, bearer, link, machines, nextJson, assertClosed } from '../lib/relay.mjs'
import { dialWs } from '../lib/ws.mjs'
import { trust } from '../lib/trust.mjs'

const env = useRelay()

async function binary(ws) {
  const m = await ws.next()
  assert.equal(m.type, 'binary', `expected a binary frame, got ${JSON.stringify(m)}`)
  return m.data
}

// A client's stream to `machine` paired through the link's `{"open":id}`: [client, machine end].
async function opened(e, token, machine, linkWs) {
  const client = await proven(e, `/v1/connect/${machine.id}`, token, device())
  const { open } = await nextJson(linkWs)
  assert.match(open, /^[0-9a-f]{32}$/)
  const end = await proven(e, `/v1/stream/${open}`, token, machine)
  return [client, end]
}

test('relay: a connect opens a stream on the link and carries binary frames both ways', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const [client, end] = await opened(e, access, machine, linkWs)
  // Past the 4 KiB a socket's buffer starts with, within the 64 KiB a frame holds.
  const up = randomBytes(60000)
  client.sendBinary(up)
  assert.deepEqual(await binary(end), up)
  const down = randomBytes(5)
  end.sendBinary(down)
  assert.deepEqual(await binary(client), down)
  client.close(1000)
  await assertClosed(end, 1000)
  linkWs.destroy()
})

test('relay: a spare the machine offered is paired with the next client without an open notice', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const spare = await proven(e, '/v1/stream/spare', access, machine)
  // The relay holds the spare once it is proven; a connect right after may race the offer.
  await new Promise((r) => setTimeout(r, 200))
  const client = await proven(e, `/v1/connect/${machine.id}`, access, device())
  client.sendBinary(Buffer.from('ping'))
  assert.deepEqual(await binary(spare), Buffer.from('ping'))
  // The link hears only the log's tip after the client's device joined, never `open`.
  for (let m = await linkWs.next(300); m.type !== 'timeout'; m = await linkWs.next(300)) {
    assert.ok(m.type === 'text' && Object.hasOwn(JSON.parse(m.text), 'log'), `the link was told ${JSON.stringify(m)}`)
  }
  client.destroy()
  linkWs.destroy()
})

test("relay: a connect to a machine outside the account's log closes 4403 untrusted, whoever's it is, and to one of the log not online 4404 offline", LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const stranger = (await e.token()).access
  const machine = device()
  const linkWs = await link(e, access, machine)
  const theirs = await proven(e, `/v1/connect/${machine.id}`, stranger, device())
  await assertClosed(theirs, 4403, 'untrusted')
  const nowhere = await proven(e, `/v1/connect/${device().id}`, access, device())
  await assertClosed(nowhere, 4403, 'untrusted')
  const away = device()
  await trust(e, access, away)
  const offline = await proven(e, `/v1/connect/${away.id}`, access, device())
  await assertClosed(offline, 4404, 'offline')
  linkWs.destroy()
})

test('relay: a stream id that is not this device\'s closes 4404, and a malformed one is 404', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  await proven(e, `/v1/connect/${machine.id}`, access, device())
  const { open } = await nextJson(linkWs)
  const impostor = await proven(e, `/v1/stream/${open}`, access, device())
  await assertClosed(impostor, 4404, 'offline')
  const unknown = await proven(e, `/v1/stream/${'a'.repeat(32)}`, access, machine)
  await assertClosed(unknown, 4404, 'offline')
  for (const path of ['/v1/stream/xyz', `/v1/connect/${'Z'.repeat(32)}`, '/v1/nothing']) {
    const r = await dialWs(`${e.relay.url}${path}`, { headers: bearer(access) })
    assert.equal(r.status, 404, `${path} answered ${r.status}`)
  }
  linkWs.destroy()
})

test('relay: a text frame on a stream closes it 1003 and the other end 1000', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const [client, end] = await opened(e, access, machine, linkWs)
  client.sendText('{"not":"binary"}')
  await assertClosed(client, 1003, 'binary frames only')
  await assertClosed(end, 1000)
  linkWs.destroy()
})

test('relay: a newer link of the same device replaces the older with 4409 and stays listed once', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const first = await link(e, access, machine)
  const second = await proven(e, '/v1/link', access, machine)
  second.sendText(JSON.stringify({ hello: { name: 'again', hostname: 'again.local', version: '1', noise: randomBytes(32).toString('base64url'), admission: 'log' } }))
  await assertClosed(first, 4409, 'replaced')
  const listed = (await machines(e, access)).json.filter((m) => m.device === machine.id)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].name, 'again')
  second.destroy()
})

test('relay: a hello that cannot be read closes the link 1007', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  for (const text of ['{"hello":{"name":"x"}}', 'not json', JSON.stringify({ hello: { name: 'x', hostname: 'h', version: '1', noise: 'AAAA' } }), 'x'.repeat(9000)]) {
    const ws = await proven(e, '/v1/link', access, device())
    ws.sendText(text)
    await assertClosed(ws, 1007, 'bad hello')
  }
})

test('relay: the metrics count on a loopback port, with no ids in them', LIMIT, async () => {
  const e = await env()
  const res = await fetch(e.relay.metrics)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type') ?? '', /^text\/plain; version=0\.0\.4/)
  const text = await res.text()
  for (const name of ['relay_connections_total', 'relay_connections_open', 'relay_refusals_total', 'relay_bytes_total', 'relay_streams_total', 'relay_machines']) {
    assert.match(text, new RegExp(`^# TYPE ${name} `, 'm'), `no ${name}`)
  }
  assert.doesNotMatch(text, /[0-9a-f]{32}/, 'a device or stream id is in the metrics')
  assert.equal((await fetch(`${e.origin}/metrics`)).status, 404, 'the metrics are served on the public port')
})

// relay limits and liveness: machines per account, streams per device, the frame size, the byte
// bucket and its one notice, pings and the silence that ends a socket (docs/RELAY.md, "Limits",
// "Liveness"). The relay here runs with small numbers so each limit is reached quickly.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { LIMIT, useRelay, device, proven, link, nextJson, assertClosed } from '../lib/relay.mjs'

const RATE = 4096
const env = useRelay({
  limits: { streams_per_device: 2, machines_per_account: 1, max_frame_bytes: 65536, bytes_per_second: RATE, burst_bytes: RATE },
  timing: { ping: 1, silence: 3 },
})

async function opened(e, token, machine, linkWs, client = device()) {
  const ws = await proven(e, `/v1/connect/${machine.id}`, token, client)
  const { open } = await nextJson(linkWs)
  return [ws, await proven(e, `/v1/stream/${open}`, token, machine)]
}

test('relay: a second machine of an account over the limit closes 4429 limited', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const first = await link(e, access, device())
  const second = await proven(e, '/v1/link', access, device())
  second.sendText(JSON.stringify({ hello: { name: 'b', hostname: 'b', version: '1', noise: randomBytes(32).toString('base64url'), admission: 'log' } }))
  await assertClosed(second, 4429, 'limited')
  const other = (await e.token()).access
  const theirs = await link(e, other, device())
  theirs.destroy()
  first.destroy()
})

test('relay: a stream past the most per device closes 4429 limited', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const client = device()
  const open = [await opened(e, access, machine, linkWs, client), await opened(e, access, machine, linkWs, client)]
  const third = await proven(e, `/v1/connect/${machine.id}`, access, client)
  await assertClosed(third, 4429, 'limited')
  open[0][0].close(1000)
  await assertClosed(open[0][1], 1000)
  const again = await opened(e, access, machine, linkWs, client)
  for (const ws of [...open.flat(), ...again]) ws.destroy()
  linkWs.destroy()
})

test('relay: a frame over the size limit closes 1008', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const [client, end] = await opened(e, access, machine, linkWs)
  client.sendBinary(randomBytes(65537))
  await assertClosed(client, 1008, 'message too large')
  await assertClosed(end, 1000)
  linkWs.destroy()
})

test('relay: a machine over its byte rate gets one throttled notice on its link and its frames still pass', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const [client, end] = await opened(e, access, machine, linkWs)
  const big = randomBytes(3 * RATE)
  end.sendBinary(big)
  end.sendBinary(big)
  const notice = await nextJson(linkWs)
  assert.deepEqual(Object.keys(notice), ['throttled'])
  const after = notice.throttled.retryAfterMs
  assert.ok(Number.isInteger(after) && after > 0 && after <= 10000, `retryAfterMs is ${after}`)
  for (let i = 0; i < 2; i += 1) {
    const m = await client.next(15000)
    assert.equal(m.type, 'binary')
    assert.deepEqual(m.data, big)
  }
  const more = await linkWs.next(500)
  assert.ok(more.type === 'timeout' || !String(more.text).includes('throttled'), 'a second notice in one episode')
  client.destroy()
  linkWs.destroy()
})

test('relay: an answering socket is pinged and stays; a silent one closes 1001', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const quiet = await link(e, (await e.token()).access, device())
  quiet.mute = true
  const started = Date.now()
  await assertClosed(quiet, 1001, 'silent', 8000)
  assert.ok(Date.now() - started >= 1500, `closed after ${Date.now() - started} ms`)
  assert.ok(linkWs.pings >= 2, `only ${linkWs.pings} pings in the silence limit`)
  assert.equal(linkWs.closed, null, 'the answering link was closed')
  linkWs.destroy()
})

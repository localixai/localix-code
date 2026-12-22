// relay: what the log says of a socket that got no stream (docs/RELAY.md, "What the relay sees and
// logs"): the endpoint it came by, the close code and the reason; a device by the first 8
// characters of its id, a guest by nothing, since it has no device and its address is not logged.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { LIMIT, useRelay, device, proven, link, assertClosed } from '../lib/relay.mjs'
import { dialWs } from '../lib/ws.mjs'

const env = useRelay({ limits: { streams_per_device: 1 } })

// The lines `no stream` written while `during` ran, at least one; the relay's output is kept by its
// last characters alone, so a line is new when it was not there before.
async function noStream(e, during) {
  const before = e.relay.output()
  const lines = () => e.relay.output().split('\n').filter((l) => l.includes(' no stream ') && !before.includes(l))
  await during()
  for (let attempt = 0; attempt < 100 && lines().length === 0; attempt += 1) await wait(20)
  return lines()
}

// A guest at `path`: no token, no proof.
async function guestAt(e, path) {
  const r = await dialWs(`${e.relay.url}${path}`)
  assert.equal(r.status, 101, `${path} answered ${r.status}`)
  return r.socket
}

test('relay: a guest that got no stream is logged under the endpoint it came by and as no device', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const waiting = await guestAt(e, `/v1/reach/${machine.id}`)
  const refusals = [
    ['pair', 4404, 'no_pairing', () => guestAt(e, `/v1/pair/${'f'.repeat(32)}`)],
    ['reach', 4404, 'offline', () => guestAt(e, `/v1/reach/${device().id}`)],
    ['reach', 4429, 'limited', () => guestAt(e, `/v1/reach/${machine.id}`)],
    // The one still waiting for its machine to dial, as the machine leaves.
    ['reach', 4404, 'offline', () => (linkWs.destroy(), waiting)],
  ]
  for (const [endpoint, code, reason, refused] of refusals) {
    const lines = await noStream(e, async () => assertClosed(await refused(), code, reason))
    assert.equal(lines.length, 1, `${endpoint} ${reason}: ${JSON.stringify(lines)}`)
    assert.match(lines[0], new RegExp(`WARN .*endpoint="${endpoint}" close=${code} reason="${reason}"`))
    assert.doesNotMatch(lines[0], /device=/)
  }
})

test('relay: a device that got no stream is logged under connect, by the first 8 characters of its id', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const [machine, client] = [device(), device()]
  const lines = await noStream(e, async () => {
    await assertClosed(await proven(e, `/v1/connect/${machine.id}`, access, client), 4403, 'untrusted')
  })
  assert.equal(lines.length, 1, JSON.stringify(lines))
  assert.match(lines[0], new RegExp(`WARN .*endpoint="connect" device="${client.id.slice(0, 8)}" close=4403 reason="untrusted"`))
})

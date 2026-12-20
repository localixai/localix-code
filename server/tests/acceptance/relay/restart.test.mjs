// relay restart: on SIGTERM the relay tells each link when to dial again and closes it 1012,
// refuses new sockets with 503 (and `/ready` says not ready), lets the open streams finish, and
// exits once they have
// (docs/RELAY.md, "Restarts").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { LIMIT, useRelay, device, proven, bearer, link, nextJson, assertClosed } from '../lib/relay.mjs'
import { dialWs } from '../lib/ws.mjs'

const env = useRelay({ timing: { drain: 20, restart_spread: 2 } })

test('relay: a restart notifies the links, drains the streams and exits', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await link(e, access, machine)
  const client = await proven(e, `/v1/connect/${machine.id}`, access, device())
  const { open } = await nextJson(linkWs)
  const end = await proven(e, `/v1/stream/${open}`, access, machine)
  const spare = await proven(e, '/v1/stream/spare', access, machine)
  await new Promise((r) => setTimeout(r, 200))

  e.relay.signal('SIGTERM')
  const notice = await nextJson(linkWs)
  assert.deepEqual(Object.keys(notice), ['restarting'])
  assert.ok(Number.isInteger(notice.restarting.inMs) && notice.restarting.inMs >= 0 && notice.restarting.inMs < 2000, `inMs is ${notice.restarting.inMs}`)
  await assertClosed(linkWs, 1012, 'restarting')
  await assertClosed(spare, 1012, 'restarting')

  const late = await dialWs(`${e.relay.url}/v1/link`, { headers: bearer(access) })
  assert.equal(late.status, 503, `a socket during the drain answered ${late.status}`)
  const probe = await fetch(new URL('/ready', e.origin))
  assert.equal(probe.status, 503, 'the pod said ready while it drained')
  const bytes = randomBytes(1000)
  client.sendBinary(bytes)
  const m = await end.next()
  assert.equal(m.type, 'binary', 'the open stream stopped carrying during the drain')
  assert.deepEqual(m.data, bytes)
  assert.equal(e.relay.exited(), null, 'the relay exited with a stream open')

  client.close(1000)
  await assertClosed(end, 1000)
  const exit = await Promise.race([e.relay.gone, new Promise((r) => setTimeout(() => r('still running'), 10000))])
  assert.deepEqual(exit, { code: 0, signal: null }, `the relay did not exit after the drain: ${e.relay.output().slice(-500)}`)
})

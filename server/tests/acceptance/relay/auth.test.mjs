// relay token renewal (docs/RELAY.md, "Token renewal"): `{"auth":"<bearer>"}` on a link is
// answered `{"authOk":{"exp":N}}` and moves the device's deadline; another account's token ends
// the link `4401 token`; at the deadline every socket of the device ends `4401 expired`, and a
// stream end with no link lives by its own token's `exp`. The account service here issues
// access tokens for 6 seconds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { LIMIT, useRelay, device, proven, link, machines, nextJson, assertClosed } from '../lib/relay.mjs'

const TTL = 6
const env = useRelay({ ttl: { access_token: TTL } })
const expOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).exp
const untilSecond = (secs) => wait(Math.max(0, secs * 1000 - Date.now()))

test('relay auth: a newer token moves the link past its first exp, and the link ends 4401 expired at the newer', LIMIT, async () => {
  const e = await env()
  const t = await e.token()
  const dev = device()
  const ws = await link(e, t.access, dev)
  const first = expOf(t.access)
  await wait(3000)
  const newer = await t.renew()
  ws.sendText(JSON.stringify({ auth: newer }))
  assert.deepEqual(await nextJson(ws), { authOk: { exp: expOf(newer) } })
  assert.ok(expOf(newer) > first, 'the renewed token expires no later than the first')
  await untilSecond(first + 1)
  assert.ok((await machines(e, newer)).json.some((m) => m.device === dev.id), 'the link ended at its first exp')
  await assertClosed(ws, 4401, 'expired', (expOf(newer) + 3) * 1000 - Date.now())
  assert.ok(Date.now() / 1000 >= expOf(newer), 'the link ended before its deadline')
})

test("relay auth: another account's token, or one that is no token, ends the link 4401 token", LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const stranger = (await e.token()).access
  for (const sent of [stranger, 'not.a.token']) {
    const ws = await link(e, access, device())
    ws.sendText(JSON.stringify({ auth: sent }))
    await assertClosed(ws, 4401, 'token')
  }
})

test('relay auth: a stream end with no link ends 4401 expired at its own exp, the other end 1000', LIMIT, async () => {
  const e = await env()
  const t = await e.token()
  await wait(2500)
  const machineToken = await t.renew()
  const machine = device()
  const machineLink = await link(e, machineToken, machine)
  const client = await proven(e, `/v1/connect/${machine.id}`, t.access, device())
  const { open } = await nextJson(machineLink)
  const end = await proven(e, `/v1/stream/${open}`, machineToken, machine)
  await assertClosed(client, 4401, 'expired', (expOf(t.access) + 3) * 1000 - Date.now())
  assert.ok(Date.now() / 1000 >= expOf(t.access), 'the stream ended before its deadline')
  await assertClosed(end, 1000)
  machineLink.destroy()
})

// relay admission by the log (docs/RELAY.md, "Admission by the log"): a device the account's log
// does not hold links but is pending: told the log's tip, not listed, and `4403 untrusted` on a
// connect from it or to it; an entry adding it upgrades its open link at once; `remove` closes
// every socket of the device `4410 removed`, and it comes back pending.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIMIT, useRelay, device, proven, link, pendingLink, machines, nextJson, assertClosed } from '../lib/relay.mjs'
import { KIND, ZERO_HEAD, bookOf, forget, keyId, take, trust } from '../lib/trust.mjs'

const env = useRelay()

const listed = async (e, token) => (await machines(e, token)).json.map((m) => m.device).sort()

test('relay trust: a device with no log is pending, told seq 0, and its genesis lists it at once', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const dev = device()
  const { ws, tip } = await pendingLink(e, access, dev)
  assert.deepEqual(tip, { seq: 0, head: ZERO_HEAD })
  assert.deepEqual(await listed(e, access), [])
  await trust(e, access, dev)
  const told = await nextJson(ws, 5000, { log: true })
  assert.deepEqual(told, { log: { seq: 1, head: bookOf(e, access).head.toString('hex') } })
  assert.deepEqual(await listed(e, access), [dev.id])
  ws.destroy()
})

test('relay trust: a pending device cannot connect or be connected, 4403 untrusted, until an entry adds it', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const machineLink = await link(e, access, machine)
  const fresh = device()
  const { ws: freshLink, tip } = await pendingLink(e, access, fresh)
  assert.equal(tip.seq, 1)
  assert.deepEqual(await listed(e, access), [machine.id])
  const from = await proven(e, `/v1/connect/${machine.id}`, access, fresh, { pending: true })
  await assertClosed(from, 4403, 'untrusted')
  const to = await proven(e, `/v1/connect/${fresh.id}`, access, machine)
  await assertClosed(to, 4403, 'untrusted')
  const spare = await proven(e, '/v1/stream/spare', access, fresh, { pending: true })
  await assertClosed(spare, 4403, 'untrusted')

  await trust(e, access, fresh)
  assert.equal((await nextJson(freshLink, 5000, { log: true })).log.seq, 2)
  assert.equal((await nextJson(machineLink, 5000, { log: true })).log.seq, 2)
  assert.deepEqual(await listed(e, access), [machine.id, fresh.id].sort())
  const client = await proven(e, `/v1/connect/${fresh.id}`, access, machine)
  const { open } = await nextJson(freshLink)
  assert.match(open, /^[0-9a-f]{32}$/)
  const end = await proven(e, `/v1/stream/${open}`, access, fresh)
  client.sendBinary(Buffer.from('upgraded'))
  assert.deepEqual((await end.next()).data, Buffer.from('upgraded'))
  for (const ws of [client, end, freshLink, machineLink]) ws.destroy()
})

test('relay trust: remove closes every socket of the device 4410 removed, and it comes back pending', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const [machine, laptop] = [device(), device()]
  const machineLink = await link(e, access, machine)
  const laptopLink = await link(e, access, laptop)
  const client = await proven(e, `/v1/connect/${machine.id}`, access, laptop)
  const { open } = await nextJson(machineLink)
  const end = await proven(e, `/v1/stream/${open}`, access, machine)
  const spare = await proven(e, '/v1/stream/spare', access, laptop)
  await new Promise((r) => setTimeout(r, 200))

  const book = bookOf(e, access)
  await take(e, access, book, book.next(KIND.remove, keyId(laptop.publicKey)))
  forget(e, access, laptop)
  await assertClosed(laptopLink, 4410, 'removed')
  await assertClosed(client, 4410, 'removed')
  await assertClosed(spare, 4410, 'removed')
  await assertClosed(end, 1000)
  assert.equal((await nextJson(machineLink, 5000, { log: true })).log.seq, book.seq)
  assert.deepEqual(await listed(e, access), [machine.id])

  const { ws: back, tip } = await pendingLink(e, access, laptop)
  assert.equal(tip.seq, book.seq)
  const again = await proven(e, `/v1/connect/${machine.id}`, access, laptop, { pending: true })
  await assertClosed(again, 4403, 'untrusted')
  back.destroy()
  machineLink.destroy()
})

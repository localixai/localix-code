// relay admission by the account (docs/RELAY.md, "Admission by the account"): a machine whose
// hello says `admission: "account"` is reached by every client of its account, the log asked
// nothing; away it is `4404 offline`; its spare is a trusted machine's; `/v1/machines` lists it
// for every token of the account and a page gets a ticket for it; an entry that removes it or a
// client ends none of those sockets; an admission of another word is a bad hello.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { LIMIT, useRelay, device, proven, link, pendingLink, accountLink, hello, machines, nextJson, assertClosed, call, PAGE } from '../lib/relay.mjs'
import { KIND, bookOf, forget, keyId, take, trust } from '../lib/trust.mjs'

const env = useRelay({ pages: true })

async function binary(ws) {
  const m = await ws.next()
  assert.equal(m.type, 'binary', `expected a binary frame, got ${JSON.stringify(m)}`)
  return m.data
}

const listed = async (e, token) => (await machines(e, token)).json.map((m) => m.device).sort()

// A client's stream to `machine` through its link's `open`, neither end held by the log.
async function opened(e, token, machine, linkWs, client = device()) {
  const ws = await proven(e, `/v1/connect/${machine.id}`, token, client, { pending: true })
  const { open } = await nextJson(linkWs)
  const end = await proven(e, `/v1/stream/${open}`, token, machine, { pending: true })
  await member(end)
  return [ws, end]
}

// The relay's word that the stream's client is a member of the account (docs/RELAY.md, "Streams").
async function member(end) {
  const m = await end.nextRaw()
  assert.equal(m.type, 'text', `expected the relay's word, got ${JSON.stringify(m)}`)
  assert.deepEqual(JSON.parse(m.text), { client: 'member' })
}

// Waits until `machine` is no longer listed for `token`.
async function away(e, token, machine) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (!(await listed(e, token)).includes(machine.id)) return
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error(`${machine.id} is still listed`)
}

test('relay account admission: a machine whose hello says account is reached by every client of its account, the log holding neither end', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const [client, end] = await opened(e, access, machine, linkWs)
  const up = randomBytes(1000)
  client.sendBinary(up)
  assert.deepEqual(await binary(end), up)
  end.sendBinary(Buffer.from('back'))
  assert.deepEqual(await binary(client), Buffer.from('back'))
  for (const ws of [client, end, linkWs]) ws.destroy()
})

test('relay account admission: away, a machine that admits by the account is 4404 offline, never 4403, and another account is still 4403 untrusted', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const stranger = (await e.token()).access
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const theirs = await proven(e, `/v1/connect/${machine.id}`, stranger, device(), { pending: true })
  await assertClosed(theirs, 4403, 'untrusted')
  linkWs.destroy()
  await away(e, access, machine)
  const offline = await proven(e, `/v1/connect/${machine.id}`, access, device(), { pending: true })
  await assertClosed(offline, 4404, 'offline')
})

test("relay account admission: its own spare is taken as a trusted machine's", LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const spare = await proven(e, '/v1/stream/spare', access, machine, { pending: true })
  await new Promise((r) => setTimeout(r, 200))
  const client = await proven(e, `/v1/connect/${machine.id}`, access, device(), { pending: true })
  client.sendBinary(Buffer.from('ping'))
  await member(spare)
  assert.deepEqual(await binary(spare), Buffer.from('ping'))
  for (const ws of [client, spare, linkWs]) ws.destroy()
})

test('relay account admission: /v1/machines lists it for every token of the account, a page included, and a page gets a ticket for it', LIMIT, async () => {
  const e = await env()
  const user = { sub: `person-${randomBytes(6).toString('hex')}` }
  const { access } = await e.token(user)
  const other = (await e.token(user)).access
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const { ws: pending } = await pendingLink(e, access, device())
  assert.deepEqual(await listed(e, other), [machine.id])
  const page = await e.pageToken(user)
  assert.deepEqual(await listed(e, page), [machine.id])
  const body = JSON.stringify({ purpose: 'connect', device: machine.id })
  const ticket = await call(e, 'POST', '/v1/ticket', { token: page, origin: PAGE, body })
  assert.equal(ticket.status, 200)
  for (const ws of [pending, linkWs]) ws.destroy()
})

test('relay account admission: an entry that removes it, or a client of its stream, ends none of those sockets', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const [founder, machine, laptop] = [device(), device(), device()]
  for (const dev of [founder, machine, laptop]) await trust(e, access, dev)
  const linkWs = await accountLink(e, access, machine)
  const [client, end] = await opened(e, access, machine, linkWs, laptop)
  const book = bookOf(e, access)
  await take(e, access, book, book.next(KIND.remove, keyId(laptop.publicKey)))
  forget(e, access, laptop)
  await take(e, access, book, book.next(KIND.remove, keyId(machine.publicKey)))
  forget(e, access, machine)
  // Every link is told the tip; the stream carries on.
  assert.equal((await nextJson(linkWs, 5000, { log: true })).log.seq, book.seq - 1)
  assert.equal((await nextJson(linkWs, 5000, { log: true })).log.seq, book.seq)
  client.sendBinary(Buffer.from('still here'))
  assert.deepEqual(await binary(end), Buffer.from('still here'))
  assert.deepEqual(await listed(e, access), [machine.id])
  for (const ws of [client, end, linkWs]) ws.destroy()
})

test('relay account admission: a hello whose admission is another word, or none, closes 1007 bad hello', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const { admission: _said, ...none } = hello('box')
  for (const h of [{ ...hello('box'), admission: 'anyone' }, none]) {
    const ws = await proven(e, '/v1/link', access, device(), { pending: true })
    ws.sendText(JSON.stringify({ hello: h }))
    await assertClosed(ws, 1007, 'bad hello')
  }
})

test('relay account admission: a machine that says log is admitted by the log', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const said = device()
  const linkWs = await link(e, access, said, hello('box', { admission: 'log', platform: 'macos' }))
  const pendingClient = await proven(e, `/v1/connect/${said.id}`, access, device(), { pending: true })
  await assertClosed(pendingClient, 4403, 'untrusted')
  linkWs.destroy()
})

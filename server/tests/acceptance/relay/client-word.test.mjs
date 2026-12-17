// relay: the relay's word on a stream's client (docs/RELAY.md, "Streams", "Guests", "Admission by
// the account"): a machine whose hello named an admission hears first, on the machine's end of
// every stream, `{"client":"member"}` for a client admitted by a bearer token or a page's ticket
// of its account and `{"client":"guest"}` for `/v1/reach` and `/v1/pair`, on a spare taken and on
// a dialled stream, before any byte the client sent, even bytes sent before the machine's end was
// there; a machine whose hello named none hears no such frame.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { LIMIT, useRelay, device, proven, link, accountLink, hello, nextJson, call, proofMessage, PAGE } from '../lib/relay.mjs'
import { dialWs } from '../lib/ws.mjs'
import { person } from '../lib/issuer.mjs'

const env = useRelay({ pages: true })
const MEMBER = { client: 'member' }
const GUEST = { client: 'guest' }

// The next frame of a machine's end: the relay's word, parsed, or a binary frame's bytes.
async function first(ws) {
  const m = await ws.next(5000)
  if (m.type === 'text') return JSON.parse(m.text)
  assert.equal(m.type, 'binary', `expected a frame, got ${JSON.stringify(m)}`)
  return m.data
}

// The machine's end dialled for the `open` its link was told.
async function dialled(e, token, machine, linkWs) {
  const { open } = await nextJson(linkWs)
  return proven(e, `/v1/stream/${open}`, token, machine, { pending: true })
}

// A spare of `machine`, held by the relay once it is proven.
async function spareOf(e, token, machine) {
  const spare = await proven(e, '/v1/stream/spare', token, machine, { pending: true })
  await new Promise((r) => setTimeout(r, 200))
  return spare
}

// A guest at `path`: no token, no proof.
async function guestAt(e, path) {
  const r = await dialWs(`${e.relay.url}${path}`)
  assert.equal(r.status, 101, `${path} answered ${r.status}`)
  return r.socket
}

// A client sends `bytes` at once; the machine's end hears `word`, then the bytes.
async function heard(client, end, word, bytes = randomBytes(64)) {
  client.sendBinary(bytes)
  assert.deepEqual(await first(end), word)
  assert.deepEqual(await first(end), bytes)
}

test('relay: a client admitted by its bearer token is member to a machine that named an admission, on a dialled stream, before bytes it sent while the machine was dialling', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const client = await proven(e, `/v1/connect/${machine.id}`, access, device(), { pending: true })
  const early = randomBytes(32)
  client.sendBinary(early)
  const end = await dialled(e, access, machine, linkWs)
  assert.deepEqual(await first(end), MEMBER)
  assert.deepEqual(await first(end), early)
  for (const ws of [client, end, linkWs]) ws.destroy()
})

test('relay: a client admitted by its bearer token is member on a spare taken', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const spare = await spareOf(e, access, machine)
  const client = await proven(e, `/v1/connect/${machine.id}`, access, device(), { pending: true })
  await heard(client, spare, MEMBER)
  for (const ws of [client, spare, linkWs]) ws.destroy()
})

test("relay: a page admitted by a ticket of the machine's account is member", LIMIT, async () => {
  const e = await env()
  const user = person()
  const { access } = await e.token(user)
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const token = await e.pageToken(user)
  const body = JSON.stringify({ purpose: 'connect', device: machine.id })
  const { json } = await call(e, 'POST', '/v1/ticket', { token, origin: PAGE, body })
  const r = await dialWs(`${e.relay.url}/v1/connect/${machine.id}?ticket=${json.ticket}`, { headers: [['Origin', PAGE]] })
  assert.equal(r.status, 101)
  const page = r.socket
  const pageDevice = device()
  const challenge = Buffer.from(JSON.parse((await page.next()).text).challenge, 'base64url')
  const sig = pageDevice.sign(proofMessage(e.origin, challenge, token))
  page.sendText(JSON.stringify({ proof: { key: Buffer.from(pageDevice.publicKey).toString('base64url'), sig: sig.toString('base64url') } }))
  const end = await dialled(e, access, machine, linkWs)
  await heard(page, end, MEMBER)
  for (const ws of [page, end, linkWs]) ws.destroy()
})

test('relay: a guest at /v1/reach is guest, on a dialled stream and on a spare', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const guest = await guestAt(e, `/v1/reach/${machine.id}`)
  const end = await dialled(e, access, machine, linkWs)
  await heard(guest, end, GUEST)
  const spare = await spareOf(e, access, machine)
  const second = await guestAt(e, `/v1/reach/${machine.id}`)
  await heard(second, spare, GUEST)
  for (const ws of [guest, end, second, spare, linkWs]) ws.destroy()
})

test('relay: a guest at /v1/pair is guest, on a dialled stream and on a spare', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const linkWs = await accountLink(e, access, machine)
  const [one, two] = [randomBytes(16).toString('hex'), randomBytes(16).toString('hex')]
  for (const nameplate of [one, two]) linkWs.sendText(JSON.stringify({ pairing: { expiresInMs: 600000, nameplate } }))
  await new Promise((r) => setTimeout(r, 200))
  const guest = await guestAt(e, `/v1/pair/${one}`)
  const end = await dialled(e, access, machine, linkWs)
  await heard(guest, end, GUEST)
  const spare = await spareOf(e, access, machine)
  const second = await guestAt(e, `/v1/pair/${two}`)
  await heard(second, spare, GUEST)
  for (const ws of [guest, end, second, spare, linkWs]) ws.destroy()
})

test("relay: a machine whose hello named admission log is told too; one that named none hears no such frame, only the client's bytes", LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const said = device()
  const saidLink = await link(e, access, said, hello('box', { admission: 'log' }))
  const client = await proven(e, `/v1/connect/${said.id}`, access, device())
  const saidEnd = await dialled(e, access, said, saidLink)
  await heard(client, saidEnd, MEMBER)
  const silent = device()
  const silentLink = await link(e, access, silent)
  const other = await proven(e, `/v1/connect/${silent.id}`, access, device())
  const end = await dialled(e, access, silent, silentLink)
  const bytes = randomBytes(16)
  other.sendBinary(bytes)
  assert.deepEqual(await first(end), bytes)
  const spare = await spareOf(e, access, silent)
  const guest = await guestAt(e, `/v1/reach/${silent.id}`)
  guest.sendBinary(bytes)
  assert.deepEqual(await first(spare), bytes)
  for (const ws of [client, saidEnd, saidLink, other, end, silentLink, spare, guest]) ws.destroy()
})

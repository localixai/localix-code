// relay pages (docs/RELAY.md, "Pages"): a page's token (the account service's, for the client
// `code-web`, with the relay as its audience) is taken for GET /v1/machines, GET /v1/log and
// POST /v1/ticket alone; an origin the relay does not serve is 403 for a plain request, a
// preflight and an upgrade, and a served one is named in the answer, never `*`; a ticket opens one
// socket (401 unknown or used, 403 for another purpose or origin), proven over the page's token;
// a page enrols through its own socket and then reaches a machine of its account; the pages'
// bearer renews a page's deadline (POST /v1/renew), a device's token never, nor a token of another
// grant; each pages' client is served from its own origins alone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIMIT, useRelay, device, link, nextJson, assertClosed, proofMessage, PAGE, OTHER_PAGE, APP_PAGE, SUBPROTOCOL } from '../lib/relay.mjs'
import { dialWs } from '../lib/ws.mjs'
import { KIND, bookOf, readLog, take } from '../lib/trust.mjs'
import { person } from '../lib/issuer.mjs'
import { accepter, doneFrame, newDevice } from '../lib/enroll.mjs'

const env = useRelay({ pages: true })

// `method path` under the relay with `token` and `origin` when given.
async function call(e, method, path, { token, origin, body } = {}) {
  const headers = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  if (origin) headers.origin = origin
  const res = await fetch(`${e.origin}${path}`, { method, headers, body })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: res.status, headers: res.headers, json }
}

const ENROLL = JSON.stringify({ purpose: 'enroll' })
const connectTo = (machine) => JSON.stringify({ purpose: 'connect', device: machine.id })

async function ticket(e, token, purpose, origin = PAGE) {
  const r = await call(e, 'POST', '/v1/ticket', { token, origin, body: purpose })
  assert.equal(r.status, 200, `the ticket answered ${r.status}`)
  assert.equal(r.json.expires_in, 30)
  assert.equal(Buffer.from(r.json.ticket, 'base64url').length, 32)
  return r.json.ticket
}

const openPage = (e, path, origin = PAGE) => dialWs(`${e.relay.url}${path}`, { headers: [['Origin', origin]] })

// A page's socket at `path`, its ticket asked for `purpose` from `origin`, proven as `dev` over
// `token`.
async function pageSocket(e, path, purpose, token, dev, origin = PAGE) {
  const t = await ticket(e, token, purpose, origin)
  const r = await openPage(e, `${path}?ticket=${t}`, origin)
  assert.equal(r.status, 101, `${path} answered ${r.status}`)
  assert.equal(r.headers['sec-websocket-protocol'], SUBPROTOCOL)
  const ws = r.socket
  const challenge = Buffer.from(JSON.parse((await ws.next()).text).challenge, 'base64url')
  const sig = dev.sign(proofMessage(e.origin, challenge, token))
  ws.sendText(JSON.stringify({ proof: { key: Buffer.from(dev.publicKey).toString('base64url'), sig: sig.toString('base64url') } }))
  return ws
}

test('relay pages: a page token reads the machines and the log, asks tickets, and does nothing else', LIMIT, async () => {
  const e = await env()
  const user = person()
  const page = await e.pageToken(user)
  const machines = await call(e, 'GET', '/v1/machines', { token: page, origin: PAGE })
  assert.deepEqual([machines.status, machines.json], [200, []])
  assert.equal(machines.headers.get('access-control-allow-origin'), PAGE)
  assert.equal((await call(e, 'GET', '/v1/log', { token: page, origin: PAGE })).status, 200)
  assert.equal((await call(e, 'POST', '/v1/log', { token: page, origin: PAGE, body: '{}' })).status, 403)
  for (const path of ['/v1/link', '/v1/stream/spare']) {
    const r = await dialWs(`${e.relay.url}${path}`, { headers: [['Authorization', `Bearer ${page}`]] })
    assert.equal(r.status, 401, `${path} with a page's token answered ${r.status}`)
  }
  const { access } = await e.token(user)
  assert.equal((await call(e, 'POST', '/v1/ticket', { token: access, origin: PAGE, body: ENROLL })).status, 401)
})

test('relay pages: an origin not served is 403 everywhere; a served one is named, never *', LIMIT, async () => {
  const e = await env()
  const page = await e.pageToken()
  const evil = 'https://evil.example'
  const plain = await call(e, 'GET', '/v1/machines', { token: page, origin: evil })
  assert.equal(plain.status, 403)
  assert.equal(plain.headers.get('access-control-allow-origin'), null)
  assert.equal((await call(e, 'OPTIONS', '/v1/ticket', { origin: evil })).status, 403)
  assert.equal((await openPage(e, '/v1/enroll?ticket=AA', evil)).status, 403)
  const preflight = await call(e, 'OPTIONS', '/v1/ticket', { origin: PAGE })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), PAGE)
  assert.match(preflight.headers.get('access-control-allow-headers'), /authorization/)
})

test('relay pages: a ticket opens one socket, for its purpose, machine and origin', LIMIT, async () => {
  const e = await env()
  const user = person()
  const page = await e.pageToken(user)
  const { access } = await e.token(user)
  const machine = device()
  await link(e, access, machine)
  assert.equal((await call(e, 'POST', '/v1/ticket', { token: page, origin: PAGE, body: connectTo(device()) })).status, 403)
  assert.equal((await call(e, 'POST', '/v1/ticket', { token: page, body: ENROLL })).status, 403)
  assert.equal((await openPage(e, `/v1/enroll?ticket=${'A'.repeat(43)}`)).status, 401)
  const once = await ticket(e, page, ENROLL)
  assert.equal((await openPage(e, `/v1/enroll?ticket=${once}`)).status, 101)
  assert.equal((await openPage(e, `/v1/enroll?ticket=${once}`)).status, 401)
  const forEnroll = await ticket(e, page, ENROLL)
  assert.equal((await openPage(e, `/v1/connect/${machine.id}?ticket=${forEnroll}`)).status, 403)
  const fromPage = await ticket(e, page, connectTo(machine))
  assert.equal((await openPage(e, `/v1/connect/${machine.id}?ticket=${fromPage}`, OTHER_PAGE)).status, 403)
})

test('relay pages: a page enrols on its own socket, then reaches a machine of its account', LIMIT, async () => {
  const e = await env()
  const user = person()
  const page = await e.pageToken(user)
  const { access } = await e.token(user)
  const a = device()
  const aLink = await link(e, access, a)
  const logId = Buffer.from((await readLog(e, access, 0)).json.logId, 'hex')
  const n = newDevice(device(), { name: 'Chrome', platform: 'browser' })
  const ws = await pageSocket(e, '/v1/enroll', ENROLL, page, n.dev)
  ws.sendText(n.req)
  assert.equal((await nextJson(ws)).enroll.held.stage, 'waiting')
  const req = (await nextJson(aLink)).enroll.req
  assert.equal(req.from, n.dev.id)
  const one = accepter(a, req)
  aLink.sendText(one.acc)
  const acc = (await nextJson(ws)).enroll.acc
  const shown = n.reveal(acc, logId, a.publicKey)
  ws.sendText(shown.frame)
  let told = await nextJson(aLink)
  // A `req` told again (the link's replay racing the broadcast) is read past.
  while (told.enroll?.req) told = await nextJson(aLink)
  const checked = one.check(told.enroll.rev)
  assert.equal(checked.code, shown.code)
  const book = bookOf(e, access)
  await take(e, access, book, book.next(KIND.add, checked.body))
  aLink.sendText(doneFrame(req.rid, book.seq))
  assert.deepEqual((await nextJson(ws)).enroll.done, { rid: req.rid, seq: book.seq })
  await assertClosed(ws, 1000)

  const client = await pageSocket(e, `/v1/connect/${a.id}`, connectTo(a), page, n.dev)
  const open = await nextJson(aLink)
  assert.equal(open.open.length, 32)
  client.close?.()
})

test('relay pages: a step not the page\'s own closes its socket 4400 enroll', LIMIT, async () => {
  const e = await env()
  const user = person()
  const page = await e.pageToken(user)
  const { access } = await e.token(user)
  await link(e, access, device())
  const n = newDevice(device(), { name: 'Chrome', platform: 'browser' })
  const ws = await pageSocket(e, '/v1/enroll', ENROLL, page, n.dev)
  ws.sendText(JSON.stringify({ enroll: { done: { rid: Buffer.alloc(16).toString('base64url'), seq: 2 } } }))
  await assertClosed(ws, 4400, 'enroll')
})

test('relay pages: the pages\' bearer renews a page\'s deadline; a device\'s token and a body naming no device do not', LIMIT, async () => {
  const e = await env()
  const user = person()
  const page = await e.pageToken(user)
  const browser = device()
  const body = JSON.stringify({ device: browser.id })
  const renewed = await call(e, 'POST', '/v1/renew', { token: page, body })
  assert.equal(renewed.status, 200, `the renewal answered ${renewed.status}`)
  assert.ok(Number.isInteger(renewed.json.exp) && renewed.json.exp > Date.now() / 1000, 'exp is the token\'s end')
  const { access } = await e.token(user)
  assert.equal((await call(e, 'POST', '/v1/renew', { token: access, body })).status, 401)
  assert.equal((await call(e, 'POST', '/v1/renew', { token: page, body: '{}' })).status, 400)
  assert.equal((await call(e, 'POST', '/v1/renew', { body })).status, 401)
})

test('relay pages: an origin is admitted only for the client it is listed under: code-web from the Web\'s origin, localix-web from the app\'s, and each from the other\'s is 403', LIMIT, async () => {
  const e = await env()
  const user = person()
  const [web, app] = [await e.pageToken(user), await e.appToken(user)]
  assert.equal((await call(e, 'GET', '/v1/machines', { token: web, origin: PAGE })).status, 200)
  assert.equal((await call(e, 'GET', '/v1/machines', { token: app, origin: APP_PAGE })).status, 200)
  assert.equal((await call(e, 'GET', '/v1/machines', { token: web, origin: APP_PAGE })).status, 403)
  assert.equal((await call(e, 'GET', '/v1/machines', { token: app, origin: PAGE })).status, 403)
  assert.equal((await call(e, 'POST', '/v1/ticket', { token: app, origin: PAGE, body: ENROLL })).status, 403)
  assert.equal((await call(e, 'POST', '/v1/ticket', { token: web, origin: APP_PAGE, body: ENROLL })).status, 403)
  const appWs = await pageSocket(e, '/v1/enroll', ENROLL, app, device(), APP_PAGE)
  assert.ok(appWs, 'the app\'s ticket opens its socket from its origin')
  const t = await ticket(e, web, ENROLL, PAGE)
  assert.equal((await openPage(e, `/v1/enroll?ticket=${t}`, APP_PAGE)).status, 403)
})

test('relay pages: a page\'s socket is held to the grant its ticket was issued under; a renewal by a token of another grant is 403 grant', LIMIT, async () => {
  const e = await env()
  const user = person()
  const signedIn = await e.pageToken(user, { gid: 'grant-one' })
  const { access } = await e.token(user)
  const a = device()
  await link(e, access, a)
  const page = device()
  const ws = await pageSocket(e, '/v1/enroll', ENROLL, signedIn, page)
  ws.sendText(newDevice(page).req)
  assert.equal((await nextJson(ws)).enroll.held.stage, 'waiting')
  const body = JSON.stringify({ device: page.id })
  const other = await e.pageToken(user, { gid: 'grant-two' })
  const refused = await call(e, 'POST', '/v1/renew', { token: other, body })
  assert.deepEqual([refused.status, refused.json], [403, { error: 'grant' }])
  const same = await e.pageToken(user, { gid: 'grant-one' })
  assert.equal((await call(e, 'POST', '/v1/renew', { token: same, body })).status, 200)
  ws.close?.()
})

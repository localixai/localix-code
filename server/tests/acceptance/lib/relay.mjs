// The relay's acceptance environment (docs/RELAY.md): a test issuer (lib/issuer.mjs) and the relay
// binary (CODE_SERVER_BIN, set by scripts/acceptance) configured against it on a free port, its
// trust logs on the run's store (a database of its own on Postgres), both stopped when the test
// file ends. A device is an Ed25519
// key made with node:crypto; it proves itself as the wire says, so these cases check the relay
// against a second implementation of the proof. `proven` makes the device one of its account's
// log first (lib/trust.mjs), unless the case asks for a pending device.
import assert from 'node:assert/strict'
import { after } from 'node:test'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, createPrivateKey, createPublicKey, randomBytes, sign, verify } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { APP, DAEMON, WEB, freePort, person, startIssuer } from './issuer.mjs'
import { dialWs } from './ws.mjs'
import { currentStore, postgresInfo, createDatabase, urlsOf } from './postgres.mjs'
import { trust } from './trust.mjs'

// The server's workspace, where the relay binary is built.
const ROOT = join(import.meta.dirname, '../../..')

// Every case gets the same generous limit; scripts/acceptance also bounds the whole run.
export const LIMIT = { timeout: 30000 }

export const SUBPROTOCOL = 'localix-relay.v2'
const PROOF_DOMAIN = Buffer.from('localix-relay/1 proof', 'ascii')
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex')

const live = new Set()
process.on('exit', () => {
  for (const child of live) child.kill('SIGKILL')
})

const b64url = (bytes) => Buffer.from(bytes).toString('base64url')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest()

// The bytes a device signs: the domain, a zero byte, the origin's length (u16, big-endian), the
// origin, the challenge and SHA-256 of the bearer token.
export const proofMessage = (origin, challenge, token) => proofOverDigest(origin, challenge, sha256(Buffer.from(token, 'ascii')))

// The same bytes over a token's `digest` alone: what a page signs with the `tokenDigest` the
// session service answered with its ticket, the token itself never seen.
export function proofOverDigest(origin, challenge, digest) {
  const o = Buffer.from(origin, 'utf8')
  const len = Buffer.alloc(2)
  len.writeUInt16BE(o.length, 0)
  return Buffer.concat([PROOF_DOMAIN, Buffer.from([0]), len, o, Buffer.from(challenge), Buffer.from(digest)])
}

// A device: its Ed25519 key from a 32-byte seed (random by default), its raw public key, and its
// id, the hex of the first 16 bytes of SHA-256 of that key.
export function device(seed = randomBytes(32)) {
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, Buffer.from(seed)]), format: 'der', type: 'pkcs8' })
  const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32)
  return {
    key,
    publicKey,
    id: sha256(publicKey).subarray(0, 16).toString('hex'),
    sign: (message) => sign(null, message, key),
    verify: (message, sig) => verify(null, message, createPublicKey(key), sig),
  }
}

const tomlValue = (v) => (Array.isArray(v) ? `[${v.map(tomlValue).join(', ')}]` : typeof v === 'number' ? String(v) : JSON.stringify(String(v)))

function relayBinary() {
  const bin = process.env.CODE_SERVER_BIN || join(ROOT, 'target/debug/code-server')
  if (!existsSync(bin)) throw new Error(`the code-server binary is not built (${bin}); scripts/acceptance builds it`)
  return bin
}

async function answers(url) {
  try {
    const res = await fetch(url)
    await res.arrayBuffer()
    return true
  } catch {
    return false
  }
}

// The server's `[store]` on the run's store, and the environment that names its database.
async function relayStore() {
  if (currentStore() !== 'postgres') return { lines: ['[store]', 'kind = "memory"'], env: {} }
  const info = postgresInfo()
  const database = await createDatabase(info, relayBinary())
  const urls = urlsOf(info, database)
  return {
    lines: ['[store]', 'kind = "postgres"', 'relay_max_connections = 4', 'session_max_connections = 4'],
    env: { RELAY_SERVER_DATABASE_URL: urls.app, SESSION_SERVER_DATABASE_URL: urls.session },
    database,
  }
}

// The path of the relay's address in every case.
export const RELAY_PATH = '/relay'

// Starts unified code-server for `issuer` at `port`; `limits` and `timing` are its optional tables.
// `restart()` kills it and starts it again on the same configuration and store.
export async function startRelay({ issuer, port, limits = {}, timing = {}, pages = [] }) {
  const metricsPort = await freePort()
  const dir = mkdtempSync(join(tmpdir(), 'code-server-test-'))
  const origin = `http://127.0.0.1:${port}${RELAY_PATH}`
  const store = await relayStore()
  const lines = [
    `issuer = ${tomlValue(issuer)}`,
    `bind = ${tomlValue(`127.0.0.1:${port}`)}`,
    `metrics_bind = ${tomlValue(`127.0.0.1:${metricsPort}`)}`,
    '',
    '[relay]',
    `url = ${tomlValue(origin)}`,
    `clients = ${tomlValue([DAEMON])}`,
  ]
  for (const p of pages) lines.push('', '[[relay.pages]]', `client = ${tomlValue(p.client)}`, `origins = ${tomlValue(p.origins)}`)
  lines.push(
    '',
    '[session]',
    `client = ${tomlValue(WEB)}`,
    `origin = ${tomlValue(`http://127.0.0.1:${port}`)}`,
    'path = "/auth"',
    '',
    ...store.lines,
  )
  for (const [table, values] of [['limits', limits], ['relay_timing', timing]]) {
    if (Object.keys(values).length === 0) continue
    lines.push('', `[${table}]`)
    for (const [k, v] of Object.entries(values)) lines.push(`${k} = ${tomlValue(v)}`)
  }
  const config = join(dir, 'code-server.toml')
  writeFileSync(config, `${lines.join('\n')}\n`)
  const sessionSecrets = {
    SESSION_SERVER_CLIENT_SECRET: randomBytes(24).toString('hex'),
    SESSION_SERVER_SEAL_KEY: randomBytes(32).toString('base64url'),
  }
  const h = { origin, url: `ws://127.0.0.1:${port}${RELAY_PATH}`, root: `http://127.0.0.1:${port}`, metrics: `http://127.0.0.1:${metricsPort}/metrics`, store: currentStore() }
  let output = ''
  let exited = null
  const spawnOne = () => {
    exited = null
    const child = spawn(relayBinary(), ['--config', config], { cwd: dir, env: { ...process.env, TZ: 'UTC', ...sessionSecrets, ...store.env }, stdio: ['ignore', 'pipe', 'pipe'] })
    live.add(child)
    const keep = (chunk) => {
      output = (output + chunk.toString('utf8')).slice(-4000)
    }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    h.gone = new Promise((r) => child.on('exit', (code, signal) => r((exited = { code, signal }))))
    h.gone.then(() => live.delete(child))
    h.signal = (name) => child.kill(name)
  }
  h.output = () => output
  h.exited = () => exited
  const ready = async () => {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      if (exited !== null) throw new Error(`code-server exited with ${exited.code ?? exited.signal}; its output:\n${output}`)
      if ((await answers(`${origin}/v1/machines`)) && (await answers(h.metrics))) return h
      await wait(50)
    }
    await h.stop()
    throw new Error(`code-server did not answer within 15 s; its output:\n${output}`)
  }
  h.stop = async () => {
    if (exited === null) h.signal('SIGKILL')
    await h.gone
    rmSync(dir, { recursive: true, force: true })
  }
  h.restart = async () => {
    if (exited === null) h.signal('SIGKILL')
    await h.gone
    spawnOne()
    return ready()
  }
  spawnOne()
  return ready()
}

// The origins a relay of `useRelay({ pages: true })` serves pages of (docs/RELAY.md, "Pages").
export const PAGE = 'https://page.example'
export const OTHER_PAGE = 'https://other.page.example'
// The installed app's origin, served for its own client (`localix-web`).
export const APP_PAGE = 'https://tauri.localhost'

// Returns `() => Promise<env>`; env = { relay, origin, token(user?), pageToken(user?) }. `limits`
// and `timing` go to the relay's configuration; `ttl.access_token` is how long the issuer's access
// tokens last (600 s unless told); with `pages` the relay serves PAGE and OTHER_PAGE for the
// client `code-web` (the session service's) and APP_PAGE for `localix-web` (the app's).
export function useRelay({ limits, timing, ttl = {}, pages = false } = {}) {
  let started = null
  const parts = []
  after(async () => {
    for (const p of parts.reverse()) await p.stop().catch(() => undefined)
  })
  return () => {
    started ??= (async () => {
      const port = await freePort()
      const issued = await startIssuer()
      parts.push({ stop: issued.close })
      const served = pages ? [{ client: WEB, origins: [PAGE, OTHER_PAGE] }, { client: APP, origins: [APP_PAGE] }] : []
      const relay = await startRelay({ issuer: issued.issuer, port, limits, timing, pages: served })
      parts.push(relay)
      const lasts = ttl.access_token ?? 600
      const now = () => Math.floor(Date.now() / 1000)
      let n = 0
      const mint = (sub, client, aud, extra = {}) => {
        n += 1
        return issued.mint({ sub, aud, client_id: client, scope: 'openid', iat: now(), exp: now() + lasts, jti: `j-${n}`, ...extra })
      }
      // An access token for the relay as localixd gets one: the issuer's, its `aud` the relay.
      // `plain` is the same person's token for the issuer's own audience; `renew()` the next one.
      // `gid` names the sign-in (the grant) every token of it was issued under, when given.
      const token = async (user = person(), { gid } = {}) => {
        const extra = gid ? { gid } : {}
        const renew = async () => mint(user.sub, DAEMON, relay.origin, extra)
        return { access: await renew(), plain: mint(user.sub, DAEMON, issued.issuer, extra), renew }
      }
      // A page's token for the relay: the client `code-web`.
      // `gid` names the sign-in the token was issued under, when given.
      const pageToken = async (user = person(), { gid } = {}) => mint(user.sub, WEB, relay.origin, gid ? { gid } : {})
      // The installed app's own token for the relay: the client `localix-web`.
      const appToken = async (user = person()) => mint(user.sub, APP, relay.origin)
      return { relay, origin: relay.origin, issuer: issued.issuer, token, pageToken, appToken }
    })()
    return started
  }
}

export const bearer = (token) => [['Authorization', `Bearer ${token}`]]

// Dials `path` with `token` and answers the challenge as `dev`; returns the open socket after the
// proof (bound to `env.address`, the relay's address, when it is not `env.origin`, where `env`
// is one process of several behind one address), asserted upgraded. `tamper(message)` may change the signed bytes. The device is made one
// of its account's log first, unless `pending`.
export async function proven(env, path, token, dev, { tamper = (m) => m, pending = false } = {}) {
  if (!pending) await trust(env, token, dev)
  const r = await dialWs(`${env.relay.url}${path}`, { headers: bearer(token) })
  assert.equal(r.status, 101, `${path} answered ${r.status}`)
  assert.equal(r.headers['sec-websocket-protocol'], SUBPROTOCOL)
  const ws = r.socket
  const first = await ws.next()
  assert.equal(first.type, 'text', `the first frame is ${JSON.stringify(first)}`)
  const challenge = Buffer.from(JSON.parse(first.text).challenge, 'base64url')
  assert.equal(challenge.length, 32)
  const sig = dev.sign(tamper(proofMessage(env.address ?? env.origin, challenge, token)))
  ws.sendText(JSON.stringify({ proof: { key: b64url(dev.publicKey), sig: b64url(sig) } }))
  return ws
}

// A machine's hello: it says how it admits (`log` unless given), and `platform` only when given.
export function hello(name = 'laptop', { noise = randomBytes(32), admission = 'log', platform } = {}) {
  const said = { name, hostname: `${name}.local`, version: '0.9.0', noise: b64url(noise), admission }
  if (platform !== undefined) said.platform = platform
  return said
}

// A machine's link in `account` admission (docs/RELAY.md, "Admission by the account"), the log
// asked nothing: proven pending, its hello sent, the log's tip read; resolves once
// `/v1/machines` lists it.
export async function accountLink(env, token, dev, h = hello('box', { admission: 'account', platform: 'linux' })) {
  const ws = await proven(env, '/v1/link', token, dev, { pending: true })
  ws.sendText(JSON.stringify({ hello: h }))
  const first = await nextJson(ws, 10000, { log: true })
  assert.deepEqual(Object.keys(first), ['log'], `the first frame of a link is ${JSON.stringify(first)}`)
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if ((await machines(env, token)).json.some((m) => m.device === dev.id)) return ws
    await wait(20)
  }
  throw new Error(`the link of ${dev.id} was not listed`)
}

// `method path` under the relay with `token` as the bearer and `body` as JSON, when given.
export async function call(env, method, path, { token, body, origin } = {}) {
  const headers = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  if (origin) headers.origin = origin
  const res = await fetch(`${env.origin}${path}`, { method, headers, body })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: res.status, headers: res.headers, json, text }
}

// `GET /v1/computers` with `token`.
export const computers = (env, token) => call(env, 'GET', '/v1/computers', { token })

// A machine's link: proven (one of its account's log), its hello sent and the log's tip it is
// told first read; resolves once `/v1/machines` lists it.
export async function link(env, token, dev, h = hello()) {
  const ws = await proven(env, '/v1/link', token, dev)
  ws.sendText(JSON.stringify({ hello: h }))
  const first = await nextJson(ws, 10000, { log: true })
  assert.deepEqual(Object.keys(first), ['log'], `the first frame of a link is ${JSON.stringify(first)}`)
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if ((await machines(env, token)).json.some((m) => m.device === dev.id)) return ws
    await wait(20)
  }
  throw new Error(`the link of ${dev.id} was not listed`)
}

// A link of `dev` as its account's log has it (pending when the log does not hold it): proven,
// its hello sent, and the log's tip it is told first.
export async function pendingLink(env, token, dev, h = hello()) {
  const ws = await proven(env, '/v1/link', token, dev, { pending: true })
  ws.sendText(JSON.stringify({ hello: h }))
  const first = await nextJson(ws, 10000, { log: true })
  assert.deepEqual(Object.keys(first), ['log'], `the first frame of a link is ${JSON.stringify(first)}`)
  return { ws, tip: first.log }
}

export async function machines(env, token) {
  const res = await fetch(`${env.origin}/v1/machines`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: res.status, headers: res.headers, json, text }
}

// The next text frame of `ws` parsed, asserted to be one; the log's tips, which every link of an
// account is told after each entry, are skipped unless `log`.
export async function nextJson(ws, ms, { log = false } = {}) {
  for (;;) {
    const m = await ws.next(ms)
    assert.equal(m.type, 'text', `expected a text frame, got ${JSON.stringify(m)}`)
    const value = JSON.parse(m.text)
    if (log || !Object.hasOwn(value, 'log')) return value
  }
}

// Asserts that `ws` is closed with `code` (and `reason` when given) within `ms`.
export async function assertClosed(ws, code, reason, ms = 10000) {
  const m = await ws.closing(ms)
  assert.equal(m.type, 'close', `expected close ${code}, got ${JSON.stringify(m)}`)
  assert.equal(m.code, code, `closed ${m.code} "${m.reason}", not ${code}`)
  if (reason !== undefined) assert.equal(m.reason, reason)
}

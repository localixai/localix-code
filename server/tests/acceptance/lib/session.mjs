// The session service's acceptance environment (docs/SESSION.md): the stand-in provider
// (lib/oidc.mjs) and the code-server binary (CODE_SERVER_BIN, set by scripts/acceptance)
// configured against it on a free port, its relay at `/relay` of the same process, which the
// session service reaches in the process with no HTTP hop; its flows, sessions and trust logs on
// the run's store (a database of its own on Postgres), all stopped when the test file ends. The
// helpers speak as a browser and a page do: cookies by name, the same-origin headers a page's
// fetch carries, redirects not followed; and as a machine does to the relay (lib/relay.mjs).
import { after } from 'node:test'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { freePort } from './issuer.mjs'
import { device, proofOverDigest } from './relay.mjs'
import { dialWs } from './ws.mjs'
import { trust } from './trust.mjs'
import { startOidc } from './oidc.mjs'
import { createDatabase, currentStore, postgresInfo, urlsOf } from './postgres.mjs'

const ROOT = join(import.meta.dirname, '../../..')
export const LIMIT = { timeout: 30000 }
export const CLIENT = 'code-web'
export const PATH = '/auth'

const live = new Set()
process.on('exit', () => {
  for (const child of live) child.kill('SIGKILL')
})

function binary() {
  const bin = process.env.CODE_SERVER_BIN || join(ROOT, 'target/debug/code-server')
  if (!existsSync(bin)) throw new Error(`the code-server binary is not built (${bin}); scripts/acceptance builds it`)
  return bin
}

// The service's `[store]` on the run's store, and the environment that names its database.
async function sessionStore() {
  if (currentStore() !== 'postgres') return { lines: ['kind = "memory"'], env: {} }
  const info = postgresInfo()
  const database = await createDatabase(info, binary(), 'CODE_SERVER_DATABASE_OWNER_URL')
  const urls = urlsOf(info, database)
  return {
    lines: ['kind = "postgres"', 'relay_max_connections = 4', 'session_max_connections = 4'],
    env: { RELAY_SERVER_DATABASE_URL: urls.app, SESSION_SERVER_DATABASE_URL: urls.session },
  }
}

// One process's configuration: the public and metrics ports, the relay at `<origin>/relay` and
// the session service at `origin`, the store and the optional tables (`{ name: { key: value } }`).
function configText({ issuer, port, metricsPort, origin, store, tables }) {
  const lines = [
    `issuer = "${issuer}"`,
    `bind = "127.0.0.1:${port}"`,
    `metrics_bind = "127.0.0.1:${metricsPort}"`,
    '',
    '[relay]',
    `url = "${origin}/relay"`,
    'clients = ["localixd"]',
    '',
    '[[relay.pages]]',
    `client = "${CLIENT}"`,
    `origins = ["${origin}"]`,
    '',
    '[session]',
    `client = "${CLIENT}"`,
    `origin = "${origin}"`,
    `path = "${PATH}"`,
    '',
    '[store]',
    ...store.lines,
  ]
  for (const [table, values] of Object.entries(tables)) {
    if (Object.keys(values).length > 0) lines.push('', `[${table}]`, ...Object.entries(values).map(([k, v]) => `${k} = ${v}`))
  }
  return `${lines.join('\n')}\n`
}

// A code-server process on `config` in `dir` with the environment `vars`, its public port at
// `root`: `start()` spawns it and resolves once `/auth/ready` answers `200`; `stop(signal)` ends
// it and waits until it is gone; `output()` is the tail of what it wrote.
function serverProcess({ dir, config, vars, root }) {
  const proc = { root, child: null, gone: Promise.resolve() }
  let output = ''
  proc.output = () => output
  proc.start = async () => {
    const child = spawn(binary(), ['--config', config], { cwd: dir, env: vars, stdio: ['ignore', 'pipe', 'pipe'] })
    live.add(child)
    proc.child = child
    proc.gone = new Promise((resolve) => child.on('exit', resolve)).then(() => live.delete(child))
    const keep = (chunk) => {
      output = (output + chunk.toString('utf8')).slice(-8000)
    }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    for (let i = 0; i < 300; i += 1) {
      if ((await fetch(`${root}${PATH}/ready`).catch(() => null))?.status === 200) return proc
      if (child.exitCode !== null) throw new Error(`code-server exited ${child.exitCode}: ${output}`)
      await wait(50)
    }
    throw new Error(`code-server was not ready within 15 s: ${output}`)
  }
  proc.stop = async (signal = 'SIGTERM') => {
    if (proc.child && proc.child.exitCode === null && proc.child.signalCode === null) proc.child.kill(signal)
    await proc.gone
  }
  return proc
}

// What a case speaks to the process through: its public port (`root`) and the relay there as
// lib/relay.mjs and lib/trust.mjs take it (`env`: its socket URL and HTTP base on that port, and
// `address`, the relay's address, which proofs are bound to).
function viewOf(base, port) {
  const relay = { url: `ws://127.0.0.1:${port}/relay` }
  return { ...base, root: `http://127.0.0.1:${port}`, env: { relay, origin: `http://127.0.0.1:${port}/relay`, address: base.relay.base } }
}

// The provider, its client's secret and the seal key of the server.
async function provider() {
  const secret = randomBytes(24).toString('hex')
  const op = await startOidc({ client: CLIENT, secret })
  const vars = { ...process.env, TZ: 'UTC', SESSION_SERVER_CLIENT_SECRET: secret, SESSION_SERVER_SEAL_KEY: randomBytes(32).toString('base64url') }
  return { op, vars }
}

// Starts the provider and code-server with `timing` (its `[session_timing]`), `limits` and
// `relayTiming` (the relay's `[limits]` and `[relay_timing]`); `issuer` overrides the issuer's
// address (one that does not answer).
export async function startSession({ timing = {}, limits = {}, relayTiming = {}, issuer = null } = {}) {
  const { op, vars } = await provider()
  const [port, metricsPort] = [await freePort(), await freePort()]
  const origin = `http://localhost:${port}`
  const dir = mkdtempSync(join(tmpdir(), 'code-session-test-'))
  const store = await sessionStore()
  const tables = { session_timing: timing, limits, relay_timing: relayTiming }
  const config = join(dir, 'code-server.toml')
  writeFileSync(config, configText({ issuer: issuer ?? op.issuer, port, metricsPort, origin, store, tables }))
  const proc = serverProcess({ dir, config, vars: { ...vars, ...store.env }, root: `http://127.0.0.1:${port}` })
  after(async () => {
    await proc.stop()
    await op.close()
    rmSync(dir, { recursive: true, force: true })
  })
  await proc.start()
  const h = viewOf({ op, relay: { base: `${origin}/relay` }, origin }, port)
  // A second process on the same store, on ports of its own: resolves to its exit code and output
  // once it stops, or `null` for a code when it was still running after 15 s (then stopped).
  const beside = async () => {
    const [p, m] = [await freePort(), await freePort()]
    const other = join(dir, 'beside.toml')
    writeFileSync(other, configText({ issuer: issuer ?? op.issuer, port: p, metricsPort: m, origin, store, tables }))
    const child = spawn(binary(), ['--config', other], { cwd: dir, env: { ...vars, ...store.env }, stdio: ['ignore', 'pipe', 'pipe'] })
    live.add(child)
    let output = ''
    child.stderr.on('data', (chunk) => (output += chunk.toString('utf8')))
    const code = await Promise.race([new Promise((resolve) => child.on('exit', resolve)), wait(15000).then(() => null)])
    if (code === null) child.kill('SIGKILL')
    live.delete(child)
    return { code, output }
  }
  return { ...h, beside, metrics: `http://127.0.0.1:${metricsPort}/metrics`, output: proc.output }
}

// An access token of the issuer for the relay of `h`, for the account of `who`: a machine's
// (`localixd`, as a daemon holds one) unless `client` names another, `code-web` a page's.
export function relayToken(h, who, client = 'localixd') {
  const now = Math.floor(Date.now() / 1000)
  return h.op.mint({ sub: who.sub, aud: h.relay.base, client_id: client, iat: now, exp: now + 600, jti: randomBytes(8).toString('hex') })
}

// A page's socket to `device` at the relay, dialled from the page's origin with the `ticket` the
// service answered and proven as the key `page` over its `tokenDigest`: the dial's answer.
export async function dialPage(h, device, { ticket, tokenDigest }, page) {
  const r = await dialWs(`${h.env.relay.url}/v1/connect/${device}?ticket=${ticket}`, { headers: [['Origin', h.origin]] })
  if (r.status !== 101) return r
  const challenge = Buffer.from(JSON.parse((await r.socket.next()).text).challenge, 'base64url')
  const sig = page.sign(proofOverDigest(h.relay.base, challenge, Buffer.from(tokenDigest, 'base64url')))
  r.socket.sendText(JSON.stringify({ proof: { key: Buffer.from(page.publicKey).toString('base64url'), sig: sig.toString('base64url') } }))
  return r
}

// A page of `who`'s account at `h` with its socket to `machine` open: signed in (unless
// `session` is given), a key of its own put in the account's log, a ticket asked and the socket
// dialled with it and proven. Resolves to
// { session, page, ticket (the service's answer), socket }.
export async function openPage(h, who, machine, { session = null } = {}) {
  const page = device()
  await trust(h.env, relayToken(h, who), page)
  const cookie = session ?? (await signIn(h, who)).session
  const asked = await post(h, '/ticket', { purpose: 'connect', device: machine.id }, cookie)
  if (asked.status !== 200) throw new Error(`the ticket answered ${asked.status}`)
  const ticket = await asked.json()
  const r = await dialPage(h, machine.id, ticket, page)
  if (r.status !== 101) throw new Error(`the page's socket answered ${r.status}`)
  return { session: cookie, page, ticket, socket: r.socket }
}

// The cookies a response sets: name -> { value, attributes (the raw `Set-Cookie`) }.
export function cookiesOf(res) {
  const out = {}
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(';')
    const at = pair.indexOf('=')
    out[pair.slice(0, at)] = { value: pair.slice(at + 1), raw: line }
  }
  return out
}

// A request to the service's `path` (under `/auth`, or absolute when it starts with `http`), as a
// browser sends it: `cookies` by name, no redirect followed.
export async function request(h, method, path, { cookies = {}, headers = {}, body, signal } = {}) {
  const cookie = Object.entries(cookies).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ')
  const url = path.startsWith('http') ? path : `${h.root}${PATH}${path}`
  return fetch(url, { method, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...headers }, body, signal })
}

export const get = (h, path, options) => request(h, 'GET', path, options)

// The headers a page's own `fetch` carries for a change.
export const PAGE = { 'sec-fetch-site': 'same-origin', 'x-localix-code': '1', 'content-type': 'application/json' }

// A page's `POST` of `value` (JSON) with the session `cookie`.
export const post = (h, path, value, cookie, headers = PAGE) =>
  request(h, 'POST', path, { cookies: { [SESSION]: cookie }, headers, body: value === undefined ? undefined : JSON.stringify(value) })

export const FLOW = '__Host-localix_code_flow'
export const SESSION = '__Host-localix_code'

// `GET /auth/signin` with `query`: the answer and the flow's cookie.
export async function startSignIn(h, query = {}) {
  const res = await get(h, `/signin?${new URLSearchParams(query)}`)
  return { res, flow: cookiesOf(res)[FLOW]?.value, location: res.headers.get('location') }
}

// The issuer's answer to the authorization request at `location`: the callback's URL.
export async function atIssuer(location) {
  const res = await fetch(location, { redirect: 'manual' })
  return res.headers.get('location')
}

// A whole sign-in of `who` (signed in at the issuer), from `/auth/signin` to the callback's
// answer: { res, session (the cookie), location, cookies }.
export async function signIn(h, who = h.op.person(), { query = { return: '/home' }, old = null } = {}) {
  h.op.as = who
  const { flow, location } = await startSignIn(h, query)
  const back = new URL(await atIssuer(location))
  const res = await get(h, `${h.root}${back.pathname}${back.search}`, { cookies: { [FLOW]: flow, [SESSION]: old } })
  const cookies = cookiesOf(res)
  return { res, who, flow, session: cookies[SESSION]?.value, location: res.headers.get('location'), cookies, callback: `${h.root}${back.pathname}${back.search}` }
}

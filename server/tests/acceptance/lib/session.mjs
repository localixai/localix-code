// The session service's acceptance environment (docs/SESSION.md): the stand-in provider
// (lib/oidc.mjs), a stand-in relay that records every request and answers as the case scripts it,
// and the session-server binary (SESSION_SERVER_BIN, set by scripts/acceptance) configured
// against both on free ports, its flows and sessions on the run's store (a database of its own on
// Postgres), all stopped when the test file ends. The helpers speak as a browser and a page do:
// cookies by name, the same-origin headers a page's fetch carries, redirects not followed.
import { after } from 'node:test'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { freePort } from './issuer.mjs'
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
  const bin = process.env.SESSION_SERVER_BIN || join(ROOT, 'target/debug/session-server')
  if (!existsSync(bin)) throw new Error(`the session-server binary is not built (${bin}); scripts/acceptance builds it`)
  return bin
}

// The stand-in relay at `/relay`: every request recorded ({ method, path, query, headers, body }),
// and `answers[path]` ({ status, body, headers?, delayMs? }, or 'drop' to close without an answer)
// its reply, after `delayMs` when given.
async function startRelay() {
  const port = await freePort()
  const relay = { base: `http://127.0.0.1:${port}/relay`, seen: [], answers: {} }
  const defaults = {
    '/v1/machines': { status: 200, body: '{"machines":[{"id":"m1","name":"studio"}]}' },
    '/v1/log': { status: 200, body: '{"seq":0,"entries":[]}' },
    '/v1/ticket': { status: 200, body: `{"ticket":"${randomBytes(16).toString('base64url')}","expires_in":30}` },
    '/v1/renew': { status: 200, body: '{"exp":1900000000}' },
  }
  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const url = new URL(req.url, relay.base)
      const path = url.pathname.replace(/^\/relay/, '')
      relay.seen.push({ method: req.method, path, query: url.search, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') })
      const answer = relay.answers[path] ?? defaults[path] ?? { status: 404, body: '{"error":"not_found"}' }
      if (answer === 'drop') return req.socket.destroy()
      setTimeout(() => {
        res.writeHead(answer.status, { 'content-type': 'application/json', ...(answer.headers ?? {}) })
        res.end(answer.body)
      }, answer.delayMs ?? 0)
    })
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  relay.close = () => new Promise((resolve) => server.close(() => resolve()))
  return relay
}

// The service's `[store]` on the run's store, and the environment that names its database.
async function sessionStore() {
  if (currentStore() !== 'postgres') return { line: 'kind = "memory"', env: {} }
  const info = postgresInfo()
  const database = await createDatabase(info, binary(), 'SESSION_SERVER_DATABASE_OWNER_URL')
  return { line: 'kind = "postgres"\nmax_connections = 4', env: { SESSION_SERVER_DATABASE_URL: urlsOf(info, database).session } }
}

// Starts the provider, the relay and session-server with `timing` (its optional table); `issuer`
// overrides the issuer's address (one that does not answer). A case that runs the real relay
// hands in the provider (`provided`: { op, secret }), the relay's address (`relayBase`) and the
// port the service listens on, so the relay can serve its origin. Resolves to the environment.
export async function startSession({ timing = {}, issuer = null, provided = null, relayBase = null, port: chosen = null } = {}) {
  const secret = provided?.secret ?? randomBytes(24).toString('hex')
  const op = provided?.op ?? (await startOidc({ client: CLIENT, secret }))
  const relay = relayBase ? { base: relayBase, seen: [], answers: {}, close: async () => undefined } : await startRelay()
  const [port, metricsPort] = [chosen ?? (await freePort()), await freePort()]
  const origin = `http://localhost:${port}`
  const dir = mkdtempSync(join(tmpdir(), 'session-test-'))
  const store = await sessionStore()
  const lines = [
    `issuer = "${issuer ?? op.issuer}"`, `client = "${CLIENT}"`, `origin = "${origin}"`, `path = "${PATH}"`,
    `relay = "${relay.base}"`, `bind = "127.0.0.1:${port}"`, `metrics_bind = "127.0.0.1:${metricsPort}"`,
    '', '[store]', store.line, '', '[timing]', ...Object.entries(timing).map(([k, v]) => `${k} = ${v}`),
  ]
  const config = join(dir, 'session.toml')
  writeFileSync(config, `${lines.join('\n')}\n`)
  const env = { ...process.env, TZ: 'UTC', SESSION_SERVER_CLIENT_SECRET: secret, SESSION_SERVER_SEAL_KEY: randomBytes(32).toString('base64url'), ...store.env }
  const child = spawn(binary(), ['--config', config], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
  live.add(child)
  let output = ''
  const keep = (chunk) => {
    output = (output + chunk.toString('utf8')).slice(-4000)
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  const h = { op, relay, origin, root: `http://127.0.0.1:${port}`, metrics: `http://127.0.0.1:${metricsPort}/metrics`, output: () => output }
  for (let i = 0; i < 200; i += 1) {
    if ((await get(h, '/ready').catch(() => null))?.status === 200) break
    if (child.exitCode !== null) throw new Error(`session-server exited ${child.exitCode}: ${output}`)
    await wait(50)
  }
  after(async () => {
    child.kill('SIGTERM')
    live.delete(child)
    await Promise.all([op.close(), relay.close()])
    rmSync(dir, { recursive: true, force: true })
  })
  return h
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
export async function request(h, method, path, { cookies = {}, headers = {}, body } = {}) {
  const cookie = Object.entries(cookies).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ')
  const url = path.startsWith('http') ? path : `${h.root}${PATH}${path}`
  return fetch(url, { method, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...headers }, body })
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

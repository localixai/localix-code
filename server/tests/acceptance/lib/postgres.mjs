// The one Postgres of an acceptance run (docs/RELAY.md and docs/SESSION.md, "Configuration"): a
// postgres:18.7-alpine container started by scripts/acceptance on a port Docker picks, with Localix
// Code's three roles, code_owner (the migrations), code_app (the relay at run time) and
// code_session (the session service at run time). Each server of a case gets a database of its
// own, migrated by the built binary (`code-server migrate`). The test files reach
// the container through CODE_TEST_POSTGRES and need no driver. A container left by a killed run is
// removed by the next one.
import { execFile, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { hostname } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { freePort } from './issuer.mjs'

export const IMAGE = 'postgres:18.7-alpine'
export const OWNER = 'code_owner'
export const APP = 'code_app'
export const SESSION = 'code_session'
export const POSTGRES_VAR = 'CODE_TEST_POSTGRES'
export const STORE_VAR = 'CODE_TEST_STORE'
const LABEL = 'localix-code-relay-acceptance'

function docker(args, { input, timeout = 60_000 } = {}) {
  return new Promise((resolve) => {
    const child = execFile('docker', args, { timeout, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
      const status = error ? (typeof error.code === 'number' ? error.code : -1) : 0
      resolve({ status, stdout: stdout ?? '', stderr: `${stderr ?? ''}${error && status === -1 ? String(error.message) : ''}` })
    })
    if (input !== undefined) child.stdin.end(input)
  })
}

// Containers of earlier runs on this host whose process is gone (a run killed before its cleanup).
function removeStale() {
  const r = spawnSync('docker', ['ps', '-a', '--filter', `label=${LABEL}`, '--filter', `label=host=${hostname()}`, '--format', '{{.ID}} {{.Label "pid"}}'], { encoding: 'utf8', timeout: 30_000 })
  for (const line of (r.stdout ?? '').split('\n').filter(Boolean)) {
    const [id, pid] = line.split(' ')
    let alive = true
    try {
      process.kill(Number(pid), 0)
    } catch {
      alive = false
    }
    if (!alive) spawnSync('docker', ['rm', '-f', '-v', id], { timeout: 30_000 })
  }
}

// The container this run is itself in, when Docker knows it (a CI job in a container beside its
// Docker): a port published on the host is not this container's, so Postgres shares its network.
async function selfContainer() {
  if (!existsSync('/.dockerenv')) return null
  const r = await docker(['inspect', '--format', '{{.Id}}', hostname()], { timeout: 30_000 })
  return r.status === 0 ? r.stdout.trim() : null
}

// Starts the container and makes the three roles. Returns the value of CODE_TEST_POSTGRES:
// { container, port, ownerPassword, appPassword, sessionPassword } or { error }.
export async function startPostgres() {
  const version = await docker(['version', '--format', '{{.Server.Version}}'], { timeout: 30_000 })
  if (version.status !== 0) return { error: `Docker is not available, and the Postgres cases need it: ${version.stderr.trim().split('\n').pop()}` }
  removeStale()
  const container = `code-relay-${process.pid}-${randomBytes(4).toString('hex')}`
  const info = { container, ownerPassword: randomBytes(12).toString('hex'), appPassword: randomBytes(12).toString('hex'), sessionPassword: randomBytes(12).toString('hex') }
  const self = await selfContainer()
  info.innerPort = self ? await freePort() : 5432
  const network = self ? ['--network', `container:${self}`] : ['-p', '127.0.0.1::5432']
  const run = await docker(
    ['run', '-d', '--rm', '--name', container, '--label', LABEL, '--label', `pid=${process.pid}`, '--label', `host=${hostname()}`, '-e', `POSTGRES_PASSWORD=${randomBytes(12).toString('hex')}`, ...network, IMAGE,
      '-c', `port=${info.innerPort}`, '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'max_connections=300'],
    { timeout: 10 * 60_000 },
  )
  if (run.status !== 0) return { error: `docker run ${IMAGE} failed: ${run.stderr.trim()}` }
  if (self) info.port = info.innerPort
  else info.port = Number((await docker(['port', container, '5432/tcp'])).stdout.trim().split('\n')[0]?.split(':').pop())
  if (!info.port) return { ...info, error: `no port for ${container}` }
  // The image's first start runs a socket-only server, then the real one: wait for TCP.
  let ready = false
  for (let i = 0; i < 240 && !ready; i += 1) {
    ready = (await docker(['exec', container, 'pg_isready', '-q', '-h', '127.0.0.1', '-p', String(info.innerPort), '-U', 'postgres'], { timeout: 10_000 })).status === 0
    if (!ready) await wait(250)
  }
  if (!ready) return { ...info, error: `${IMAGE} did not become ready within 60 s` }
  const roles = await sql(info, `CREATE ROLE ${OWNER} LOGIN PASSWORD '${info.ownerPassword}'; CREATE ROLE ${APP} LOGIN PASSWORD '${info.appPassword}'; CREATE ROLE ${SESSION} LOGIN PASSWORD '${info.sessionPassword}';`)
  if (roles.status !== 0) return { ...info, error: `the roles could not be made: ${roles.stderr}` }
  return info
}

export function stopPostgres(info) {
  if (info?.container) spawnSync('docker', ['rm', '-f', '-v', info.container], { timeout: 60_000 })
}

// What the test processes see: the running Postgres, or an error naming why there is none.
export function postgresInfo() {
  const text = process.env[POSTGRES_VAR]
  if (!text) throw new Error(`${POSTGRES_VAR} is not set: the Postgres cases run under scripts/acceptance, which starts ${IMAGE}`)
  const info = JSON.parse(text)
  if (info.error) throw new Error(info.error)
  return info
}

// The store the cases of this process run on: CODE_TEST_STORE, else memory.
export const currentStore = () => process.env[STORE_VAR] || 'memory'

export function urlsOf(info, database) {
  const at = `127.0.0.1:${info.port}/${database}`
  return {
    app: `postgres://${APP}:${info.appPassword}@${at}`,
    session: `postgres://${SESSION}:${info.sessionPassword}@${at}`,
    owner: `postgres://${OWNER}:${info.ownerPassword}@${at}`,
  }
}

// Runs `text` with psql inside the container as the superuser.
function sql(info, text) {
  const args = ['exec', '-i', info.container, 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-p', String(info.innerPort ?? 5432), '-U', 'postgres', '-d', 'postgres']
  return docker(args, { input: text, timeout: 60_000 })
}

// A new database for one server, owned by code_owner and brought to head by `bin migrate` with the
// owner's URL in `ownerVar` (`CODE_SERVER_DATABASE_OWNER_URL` for unified `code-server`): its name.
export async function createDatabase(info, bin, ownerVar = 'CODE_SERVER_DATABASE_OWNER_URL') {
  const name = `code_${randomBytes(6).toString('hex')}`
  const made = await sql(info, `CREATE DATABASE ${name} OWNER ${OWNER};`)
  if (made.status !== 0) throw new Error(`CREATE DATABASE ${name} failed: ${made.stderr}`)
  const env = { ...process.env, TZ: 'UTC', [ownerVar]: urlsOf(info, name).owner }
  delete env.RELAY_SERVER_DATABASE_URL
  delete env.SESSION_SERVER_DATABASE_URL
  const r = spawnSync(bin, ['migrate'], { env, encoding: 'utf8', timeout: 120_000, killSignal: 'SIGKILL' })
  if (r.status !== 0) throw new Error(`${bin} migrate failed (exit ${r.status ?? r.signal}): ${`${r.stderr ?? ''}${r.stdout ?? ''}`.trim()}`)
  return name
}

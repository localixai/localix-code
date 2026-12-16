/**
 * A page paired by a code with the localixd of its own computer (localixd `docs/link.md`,
 * "Pairing: XXpsk3", "The same stream on this machine"), in each engine, against the run's real
 * daemon on a loopback port of its own, signed in nowhere: the code pairs once, the page then
 * connects on the pinned key with no relay and the daemon's `access.log` says `via local`; a code
 * used already, or one never made (its nameplate names no invite), is `no_invite` and pins
 * nothing, and a page whose device is revoked is refused once the daemon takes the revocation.
 */
import { expect, test } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { withRelay } from '../../support/relay.ts'

test.describe.configure({ timeout: 120_000 })

interface Daemon {
  readonly address: string
  /** A fresh code, as `localixd devices add --profile owner` shows it; never printed. */
  readonly code: () => string
  readonly run: (...args: string[]) => string
  readonly home: string
  readonly child: ChildProcess
}

const CODE = /[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/

/** The run's daemon in a folder of its own, listening on `port` of the loopback. */
async function startDaemon(port: number): Promise<Daemon> {
  const bin = process.env['LOCALIX_RIG_BIN']
  if (!bin) throw new Error('no LOCALIX_RIG_BIN: run the rig tests by `bun run test:relay`')
  const program = resolve(bin, 'localixd')
  const home = mkdtempSync(join(tmpdir(), 'localix-paired-'))
  const env = { ...process.env, LOCALIXD_HOME: home }
  const child = spawn(program, ['serve', '--listen', `127.0.0.1:${String(port)}`], {
    env,
    stdio: 'ignore',
  })
  const run = (...args: string[]) => execFileSync(program, args, { env, encoding: 'utf8' })
  // `devices add` reaches the running serve and fails until its socket is up; `devices list`
  // reads access.toml alone and answers before that, so the wait is for a code itself (one
  // nobody types).
  for (let tries = 0; ; tries += 1) {
    try {
      run('devices', 'add', '--profile', 'owner')
      break
    } catch (error) {
      if (tries > 100) throw error
      await new Promise((done) => setTimeout(done, 100))
    }
  }
  const code = () => CODE.exec(run('devices', 'add', '--profile', 'owner'))?.[0] ?? ''
  return { address: `ws://127.0.0.1:${String(port)}/v1/local`, code, run, home, child }
}

let daemon: Daemon
test.beforeEach(async () => {
  // A port per worker, apart from every daemon's default (7787) and the rig's.
  daemon = await startDaemon(7900 + test.info().parallelIndex)
})
test.afterEach(async () => {
  // Gone before the next test's daemon takes the same port.
  const exited = new Promise((done) => daemon.child.once('exit', done))
  daemon.child.kill()
  await exited
  rmSync(daemon.home, { recursive: true, force: true })
})

type Paired = {
  pairedPair: (address: string, code: string) => Promise<string>
  pairedConnect: (address: string) => Promise<Record<string, unknown>>
  pairedKept: (address: string) => Promise<boolean>
}
type Page = Parameters<typeof withRelay>[0]
const pair = (page: Page, code: string) =>
  page.evaluate(
    ([address, typed]) => (globalThis as unknown as Paired).pairedPair(address, typed),
    [daemon.address, code] as const,
  )
const connected = (page: Page) =>
  page.evaluate(([address]) => (globalThis as unknown as Paired).pairedConnect(address), [
    daemon.address,
  ] as const)
const kept = (page: Page) =>
  page.evaluate(([address]) => (globalThis as unknown as Paired).pairedKept(address), [
    daemon.address,
  ] as const)
const viaLocal = () =>
  readFileSync(join(daemon.home, 'access.log'), 'utf8')
    .split('\n')
    .filter((line) => line.includes('"event":"connect"') && line.includes('"via":"local"')).length

test('a code pairs once, and the page then opens the daemon on its key alone', async ({ page }) => {
  await withRelay(page)
  const code = daemon.code()
  expect(await pair(page, code)).toBe('paired')
  expect(await kept(page)).toBe(true)
  expect(await connected(page)).toEqual({ protocol: 6, sessions: true, projects: true })
  expect(viaLocal()).toBeGreaterThan(0)
  expect(await pair(page, code)).toBe('no_invite')
})

test('a code never made pairs nothing; a revoked page is refused', async ({ page }) => {
  await withRelay(page)
  const made = daemon.code()
  const wrong = `${made.slice(0, -1)}${made.endsWith('0') ? '1' : '0'}`
  expect(await pair(page, wrong)).toBe('no_invite')
  // The nameplate names the invite: a wrong code names none, so the daemon has no invite for it.
  expect(await kept(page)).toBe(false)
  expect(await pair(page, made)).toBe('paired')
  const device = /web-[0-9a-f]+/.exec(daemon.run('devices', 'list'))?.[0] ?? ''
  daemon.run('devices', 'revoke', device)
  // The running daemon takes the revocation when it sees access.toml change, a moment after.
  await expect.poll(() => connected(page), { timeout: 10_000 }).toHaveProperty('failed')
})

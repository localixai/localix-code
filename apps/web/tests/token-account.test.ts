/**
 * The token-holding account port (`token-account.ts`): an authentication socket end triggers a
 * single-flight token refresh and notifies hosts via `refreshed`, non-auth/quiet closes do not,
 * and `refreshIfStale` refreshes only when the token's scheduled refresh moment has passed. While
 * a socket is open its deadline at the relay is kept: a minute before the token it was opened with
 * ends, the relay is asked to move it, with a fresh token.
 */
import { expect, test } from 'bun:test'

import type { SignedIn } from '../src/host/account-port.ts'
import { seenComputers } from '../src/host/account-computers.ts'
import type { ComputersOf } from '../src/host/token-account.ts'
import { tokenWay } from '../src/host/token-account.ts'
import { claimsOf } from '../src/host/tokens.ts'
import { fakeIssuer, issuerDeps, memoryStore } from './support/issuer.ts'

const ORIGIN = 'http://127.0.0.1:5312'

const computers: ComputersOf = {
  list: () => Promise.resolve([]),
  watch: () => Promise.resolve({ computers: [], revision: null }),
  forget: () => Promise.resolve('removed'),
  renew: () => Promise.resolve(0),
}

async function signedIn(of: ComputersOf = computers) {
  const issuer = fakeIssuer()
  const store = memoryStore()
  const clock: { now: number; due: { at: number; run: () => void } | null } = { now: 0, due: null }
  const heard: string[] = []
  const deps = issuerDeps(issuer, store, clock, heard)
  const way = tokenWay(deps, ORIGIN, of)
  const address = new URL(await way.signIn({}))
  const state = address.searchParams.get('state') ?? ''
  const session = (await way.returned(`${ORIGIN}/?code=c1&state=${state}`)) as SignedIn
  return { issuer, store, clock, heard, session }
}

const flush = () => new Promise<void>((done) => setTimeout(done, 0))

test('opened()("auth") triggers a refresh and notifies hosts; other closes do not', async () => {
  const s = await signedIn()
  const first = s.session.reach()
  const before = s.issuer.asked.length

  const normalClose = s.session.opened()
  normalClose()
  const quietClose = s.session.opened()
  quietClose('quiet')
  await flush()
  expect(s.issuer.asked.length).toBe(before)
  expect(s.heard).toEqual([])

  const authClose = s.session.opened()
  authClose('auth')
  // A repeated call on the same handle is ignored.
  authClose('auth')
  await flush()
  expect(s.issuer.asked.length).toBe(before + 1)
  expect(s.heard).toEqual(['refreshed'])
  expect(s.session.reach()).not.toEqual(first)
})

test('refreshIfStale skips fresh tokens and shares a single flight with auth closes on wake', async () => {
  const s = await signedIn()
  const before = s.issuer.asked.length

  // Still fresh: no token endpoint request on wake.
  s.clock.now = 60_000
  await s.session.refreshIfStale?.()
  expect(s.issuer.asked.length).toBe(before)
  expect(s.heard).toEqual([])

  // Past refreshAtMs after phone sleep: concurrent wake refresh and auth close share one flight.
  s.clock.now = 600_000
  const close = s.session.opened()
  const waking = s.session.refreshIfStale?.()
  close('auth')
  await waking
  await flush()
  expect(s.issuer.asked.length).toBe(before + 1)
  expect(s.heard).toEqual(['refreshed'])
})

test('a token the relay refuses is renewed once as the computers are watched', async () => {
  const bearers: (string | null)[] = []
  const refusals = [401, 403]
  // The relay's own answers, read as the app reads them.
  const fetcher = (_url: string, init?: RequestInit) => {
    bearers.push(new Headers(init?.headers).get('authorization'))
    const status = refusals.shift()
    return Promise.resolve(
      status === undefined
        ? new Response('[]', { headers: { revision: 'r1' } })
        : new Response('{"error":"expired"}', { status }),
    )
  }
  const watch: ComputersOf['watch'] = (relay, token, wait, signal) =>
    seenComputers(relay, token, { wait, signal }, fetcher)
  const s = await signedIn({ ...computers, watch })
  const { signal } = new AbortController()
  // Refused with the fresh token too: said as it came, never asked in a loop.
  expect(await s.session.watch(null, signal).catch((e: unknown) => e)).toBeInstanceOf(Error)
  expect(bearers).toHaveLength(2)
  expect(bearers[1]).not.toBe(bearers[0])
  refusals.push(401)
  expect(await s.session.watch(null, signal)).toEqual({ computers: [], revision: 'r1' })
  expect(bearers).toHaveLength(4)
})

test('an open socket’s deadline is moved with a fresh token a minute before it ends', async () => {
  const renewed: string[] = []
  const s = await signedIn({
    ...computers,
    renew: (_relay, token) => (renewed.push(token), Promise.resolve(20_000)),
  })
  const opened = s.session.reach()
  const token = 'token' in opened ? opened.token : ''
  const close = s.session.opened()
  // The keep is due a minute before the token it was opened with ends.
  const due = (claimsOf(token)?.exp ?? 0) * 1000 - 60_000
  expect(s.clock.due?.at).toBe(due)
  s.clock.now = due
  s.clock.due?.run()
  await flush()
  await flush()
  expect(renewed).toHaveLength(1)
  expect(renewed[0]).not.toBe(token)
  // The new deadline is the next due moment.
  expect(s.clock.due?.at).toBe(20_000_000 - 60_000)
  close()
})

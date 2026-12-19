/**
 * The token-holding account port (`token-account.ts`): an authentication socket end triggers a
 * single-flight token refresh and notifies hosts via `refreshed`, non-auth/quiet closes do not,
 * and `refreshIfStale` refreshes only when the token's scheduled refresh moment has passed.
 */
import { expect, test } from 'bun:test'

import type { SignedIn } from '../src/host/account-port.ts'
import type { ComputersOf } from '../src/host/token-account.ts'
import { tokenWay } from '../src/host/token-account.ts'
import { fakeIssuer, issuerDeps, memoryStore } from './support/issuer.ts'

const ORIGIN = 'http://127.0.0.1:5312'

const computers: ComputersOf = {
  list: () => Promise.resolve([]),
  watch: () => Promise.resolve({ computers: [], revision: null }),
  forget: () => Promise.resolve('removed'),
}

async function signedIn() {
  const issuer = fakeIssuer()
  const store = memoryStore()
  const clock: { now: number; due: { at: number; run: () => void } | null } = { now: 0, due: null }
  const heard: string[] = []
  const deps = issuerDeps(issuer, store, clock, heard)
  const way = tokenWay(deps, ORIGIN, computers)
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

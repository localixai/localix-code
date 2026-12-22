/**
 * The account session: the code exchanged and the relay's token asked with `resource`, the
 * refresh token kept in the tab and rotated, a refresh at its one due moment, a refused refresh
 * ending the session, an unreachable issuer keeping it, and sign-out revoking and forgetting.
 * Only the issuer saying the grant is gone ends it: any other error keeps the token and waits
 * longer before each next try; one refresh runs at a time.
 */
import { expect, test } from 'bun:test'

import {
  AccountSession,
  keptProfile,
  OutOfReach,
  signIn,
  signInUnderWay,
} from '../src/host/session.ts'
import { SignInError } from '../src/host/account-port.ts'
import { fakeIssuer, issuerDeps, memoryStore } from './support/issuer.ts'

const ORIGIN = 'http://127.0.0.1:5312'

function setUp() {
  const issuer = fakeIssuer()
  const store = memoryStore()
  const clock: { now: number; due: { at: number; run: () => void } | null } = { now: 0, due: null }
  const heard: string[] = []
  return { issuer, store, clock, heard, deps: issuerDeps(issuer, store, clock, heard) }
}

async function signedIn(s: ReturnType<typeof setUp>): Promise<AccountSession> {
  const address = new URL(await signIn(s.deps, ORIGIN))
  const state = address.searchParams.get('state') ?? ''
  const session = await AccountSession.returned(s.deps, `${ORIGIN}/?code=c1&state=${state}`)
  if (session === null) throw new Error('not signed in')
  return session
}

test('signing in exchanges the code, then asks the relay token with resource', async () => {
  const s = setUp()
  const session = await signedIn(s)
  const [exchange, relay] = s.issuer.asked
  expect(exchange?.['grant_type']).toBe('authorization_code')
  expect(exchange?.['code']).toBe('c1')
  expect(exchange?.['redirect_uri']).toBe(`${ORIGIN}/`)
  expect(exchange?.['client_id']).toBe('localix-web')
  expect(exchange?.['code_verifier']).toHaveLength(43)
  expect(relay?.['grant_type']).toBe('refresh_token')
  expect(relay?.['refresh_token']).toBe('r1')
  expect(relay?.['resource']).toBe('http://localhost:8787/relay')
  expect(session.scope).toEqual([
    'http://localhost:8787',
    'person-1',
    'http://localhost:8787/relay',
    'localix-web',
  ])
  expect(s.store.items.get('localix.web.refresh')).toBe('r2')
  expect(s.store.items.has('localix.web.signin')).toBe(false)
  expect(s.clock.due?.at).toBe(540_000)
})

test('a sign-in is under way from its start until its answer is read', async () => {
  const s = setUp()
  expect(signInUnderWay(s.deps)).toBe(false)
  await signedIn(s)
  expect(signInUnderWay(s.deps)).toBe(false)
  await signIn(s.deps, ORIGIN)
  expect(signInUnderWay(s.deps)).toBe(true)
})

test('an answer for another sign-in is refused and nothing is exchanged', async () => {
  const s = setUp()
  await signIn(s.deps, ORIGIN)
  const forged = await AccountSession.returned(s.deps, `${ORIGIN}/?code=c1&state=other`).catch(
    (e: unknown) => e,
  )
  expect(forged).toBeInstanceOf(SignInError)
  expect(s.issuer.asked).toEqual([])
})

test('an answer for another sign-in leaves the one under way to its own answer', async () => {
  const s = setUp()
  const state = new URL(await signIn(s.deps, ORIGIN)).searchParams.get('state') ?? ''
  const read = (query: string) =>
    AccountSession.returned(s.deps, `${ORIGIN}/${query}`).catch((e: unknown) => e)
  expect(await read('?code=c0&state=other')).toBeInstanceOf(SignInError)
  expect(await read('?error=access_denied')).toBeInstanceOf(SignInError)
  expect(signInUnderWay(s.deps)).toBe(true)
  expect(await read(`?code=c1&state=${state}`)).toBeInstanceOf(AccountSession)
  // Its own answer is read once.
  expect(signInUnderWay(s.deps)).toBe(false)
  expect(await read(`?code=c1&state=${state}`)).toBeInstanceOf(SignInError)
})

test("a refusal of the sign-in's own, or a page opened with no answer, ends it", async () => {
  const s = setUp()
  const state = new URL(await signIn(s.deps, ORIGIN)).searchParams.get('state') ?? ''
  const refused = AccountSession.returned(s.deps, `${ORIGIN}/?error=access_denied&state=${state}`)
  expect(await refused.catch((e: unknown) => e)).toBeInstanceOf(SignInError)
  expect(signInUnderWay(s.deps)).toBe(false)
  await signIn(s.deps, ORIGIN)
  expect(await AccountSession.returned(s.deps, `${ORIGIN}/`)).toBeNull()
  expect(signInUnderWay(s.deps)).toBe(false)
})

test('a reload resumes from the kept refresh token; none kept is no session', async () => {
  const s = setUp()
  expect(await AccountSession.returned(s.deps, `${ORIGIN}/`)).toBeNull()
  await signedIn(s)
  const again = await AccountSession.returned(s.deps, `${ORIGIN}/`)
  expect(again?.token()).toContain('.')
  expect(s.store.items.get('localix.web.refresh')).toBe('r3')
})

test('the token is refreshed at its moment and the hosts are told', async () => {
  const s = setUp()
  const session = await signedIn(s)
  const first = session.token()
  s.clock.now = 540_000
  s.clock.due?.run()
  await Bun.sleep(0)
  expect(session.token()).not.toBe(first)
  expect(s.heard).toEqual(['refreshed'])
  expect(s.clock.due?.at).toBe(1_080_000)
})

test('an unreachable issuer keeps the session; a refusal ends it', async () => {
  const s = setUp()
  const session = await signedIn(s)
  s.issuer.reachable = false
  await session.refresh()
  expect(s.heard).toEqual([])
  expect(s.store.items.has('localix.web.refresh')).toBe(true)
  s.issuer.reachable = true
  s.issuer.answers.push({ status: 400, body: { error: 'invalid_grant' } })
  await session.refresh()
  expect(s.heard).toEqual(['ended'])
  expect(session.token()).toBe('')
  expect(s.store.items.has('localix.web.refresh')).toBe(false)
})

test('signing out revokes the refresh token and forgets both', async () => {
  const s = setUp()
  const session = await signedIn(s)
  await session.signOut()
  expect(s.issuer.revoked).toEqual(['r2'])
  expect(session.token()).toBe('')
  expect(s.store.items.size).toBe(0)
  expect(s.clock.due).toBeNull()
  expect(s.heard).toEqual(['signed out'])
})

test('signing in asks who the person is with the first token, and keeps it for the tab', async () => {
  const s = setUp()
  const address = new URL(await signIn(s.deps, ORIGIN))
  expect(address.searchParams.get('scope')).toBe('openid email profile')
  expect(keptProfile(s.deps)).toBeNull()
  const session = await signedIn(s)
  // The exchanged token is the issuer's own (its `aud`), the one UserInfo takes.
  expect(s.issuer.userinfo).toHaveLength(1)
  expect(keptProfile(s.deps)).toEqual({
    name: 'Ana Lima',
    email: 'ana@example.com',
    login: 'ana',
    picture: 'https://pictures.example/ana.png',
  })
  await session.signOut()
  expect(keptProfile(s.deps)).toBeNull()
})

test('an unverified email is no email, and a UserInfo that refuses leaves the sign-in standing', async () => {
  const s = setUp()
  s.issuer.profile = { sub: 'person-1', email: 'x@example.com', email_verified: false }
  await signedIn(s)
  expect(keptProfile(s.deps)).toEqual({ name: null, email: null, login: null, picture: null })
  const t = setUp()
  t.issuer.profile = null
  const session = await signedIn(t)
  expect(session.token()).toContain('.')
  expect(keptProfile(t.deps)).toBeNull()
})

test('an error that says nothing of the grant keeps the session, each wait longer than the last', async () => {
  const s = setUp()
  const session = await signedIn(s)
  const token = session.token()
  for (const [error, wait] of [
    ['server_error', 5000],
    ['temporarily_unavailable', 10_000],
    ['invalid_target', 20_000],
  ] as const) {
    s.issuer.answers.push({ status: 503, body: { error } })
    s.clock.now += 1000
    await session.refresh()
    expect(s.clock.due?.at).toBe(s.clock.now + wait)
  }
  expect(s.heard).toEqual([])
  expect(session.token()).toBe(token)
  expect(s.store.items.has('localix.web.refresh')).toBe(true)
  // The next answer that goes is taken, and the waits start over.
  await session.refresh()
  expect(s.heard).toEqual(['refreshed'])
  s.issuer.reachable = false
  await session.refresh()
  expect(s.clock.due?.at).toBe(s.clock.now + 5000)
})

test('two refreshes at once spend the refresh token once and notify once', async () => {
  const s = setUp()
  const session = await signedIn(s)
  const before = s.issuer.asked.length
  await Promise.all([session.refresh(), session.refresh(), session.refresh()])
  expect(s.issuer.asked.length - before).toBe(1)
  expect(s.heard).toEqual(['refreshed'])
})

test('refreshIfStale skips fresh tokens and refreshes expired tokens after sleep', async () => {
  const s = setUp()
  const session = await signedIn(s)
  const first = session.token()
  const before = s.issuer.asked.length
  // Still fresh before the scheduled refresh moment (540_000 ms): no network call.
  s.clock.now = 120_000
  await session.refreshIfStale()
  expect(s.issuer.asked.length).toBe(before)
  expect(session.token()).toBe(first)
  expect(s.heard).toEqual([])
  // Clock jumped past refreshAtMs during device sleep without firing the timer.
  s.clock.now = 600_000
  await Promise.all([session.refreshIfStale(), session.refreshIfStale()])
  expect(s.issuer.asked.length).toBe(before + 1)
  expect(session.token()).not.toBe(first)
  expect(s.heard).toEqual(['refreshed'])
  // After sign-out, refreshIfStale is a no-op.
  await session.signOut()
  const afterOut = s.issuer.asked.length
  s.clock.now = 2_000_000
  await session.refreshIfStale()
  expect(s.issuer.asked.length).toBe(afterOut)
})

test('a reload with the issuer busy is out of reach, the token kept; gone, it is no session', async () => {
  const s = setUp()
  await signedIn(s)
  s.issuer.answers.push({ status: 503, body: { error: 'temporarily_unavailable' } })
  const busy = await AccountSession.returned(s.deps, `${ORIGIN}/`).catch((e: unknown) => e)
  expect(busy).toBeInstanceOf(OutOfReach)
  expect(s.store.items.has('localix.web.refresh')).toBe(true)
  s.issuer.answers.push({ status: 400, body: { error: 'invalid_grant' } })
  expect(await AccountSession.returned(s.deps, `${ORIGIN}/`)).toBeNull()
  expect(s.store.items.has('localix.web.refresh')).toBe(false)
})

test('a session with no name kept asks who signed in again at the next load', async () => {
  const s = setUp()
  // UserInfo refused at the sign-in: the session stands without a name.
  s.issuer.profile = null
  await signedIn(s)
  expect(keptProfile(s.deps)).toBeNull()
  s.issuer.profile = { sub: 'person-1', name: 'Ana Lima' }
  const before = s.issuer.userinfo.length
  await AccountSession.returned(s.deps, `${ORIGIN}/`)
  expect(s.issuer.userinfo.length).toBe(before + 1)
  expect(keptProfile(s.deps)?.name).toBe('Ana Lima')
  // Named, it is not asked again at each load.
  await AccountSession.returned(s.deps, `${ORIGIN}/`)
  expect(s.issuer.userinfo.length).toBe(before + 1)
})

test('signing out while a refresh is in flight never resurrects the stored refresh token', async () => {
  const s = setUp()
  const session = await signedIn(s)
  const refreshing = session.refresh()
  await session.signOut()
  await refreshing
  expect(s.store.items.has('localix.web.refresh')).toBe(false)
  expect(s.heard).not.toContain('refreshed')
})

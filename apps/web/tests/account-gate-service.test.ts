/**
 * The gate over Localix Code's session service, where it differs from a page that holds its own
 * tokens (the server's `docs/SESSION.md`): any ask answered `401 signed_out` ends the session in
 * the page, said so; the service or the relay out of reach (`503`, `502`) keeps it and stops out of
 * reach; an answer not of the stated shape is never read as a session; a failed sign-in comes
 * back as `?signin=<code>`, read against the contract's codes; Sign Out is the service's.
 */
import { expect, test } from 'bun:test'

import type { Reach } from '@localix-code/transport-relay'
import { RelayError } from '@localix-code/transport-relay'

import { AccountGate } from '../src/host/account-gate.ts'
import { ComputersError } from '../src/host/account-computers.ts'
import { DESK, ENDED, PATHS, setUp, UNREACHABLE } from './support/gate.ts'
import type { FakeService } from './support/session-service.ts'

const made = PATHS[1].made

/** Signed in at the service, the gate's pass run. */
async function signedIn(machines: () => Promise<readonly (typeof DESK)[]>) {
  const s = setUp(machines, 'joined', made)
  s.back()
  return s
}

const service = (s: ReturnType<typeof setUp>): FakeService => {
  if (s.service === undefined) throw new Error('not the service path')
  return s.service
}

test('a session the service says is gone goes back to the ways in, saying so', async () => {
  const s = await signedIn(() => Promise.reject(new ComputersError(401)))
  await s.gate.open()
  expect(s.gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: ENDED })
  expect(s.deps.account.profile()).toBeNull()
})

for (const status of [502, 503]) {
  test(`the relay or the service out of reach (${status}) keeps the session and stops`, async () => {
    let calls = 0
    const s = await signedIn(() =>
      calls++ === 0 ? Promise.reject(new ComputersError(status)) : Promise.resolve([DESK]),
    )
    await s.gate.open()
    expect(s.gate.view()).toEqual({ at: 'stopped', why: UNREACHABLE })
    await s.gate.retry()
    expect(s.gate.view()).toEqual({ at: 'open' })
  })
}

test('who is signed in out of reach at load stops out of reach, never signed out', async () => {
  const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
  service(s).next.set('/session', [{ status: 503, body: { error: 'unavailable' } }])
  await s.gate.open()
  expect(s.gate.view()).toEqual({ at: 'stopped', why: UNREACHABLE })
})

const NOT_A_SESSION: readonly unknown[] = [
  'signed in',
  { signedIn: 'yes' },
  { signedIn: true },
  { signedIn: true, account: { issuer: 'i', sub: 's' }, client: 'code-web', profile: {} },
  {
    signedIn: true,
    account: { issuer: 'i', sub: '' },
    relay: 'https://relay.test',
    client: 'code-web',
    profile: { name: null, email: null, login: null, picture: null },
  },
  {
    signedIn: true,
    account: { issuer: 'i', sub: 's' },
    relay: 'javascript:alert(1)',
    client: 'code-web',
    profile: { name: null, email: null, login: null, picture: null },
  },
  {
    signedIn: true,
    account: { issuer: 'i', sub: 's' },
    relay: 'https://relay.test',
    client: 'code-web',
    profile: { name: 7, email: null, login: null, picture: null },
  },
]

test('an answer not of the stated shape is never a session', async () => {
  for (const body of NOT_A_SESSION) {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
    service(s).next.set('/session', [{ status: 200, body }])
    await s.gate.open()
    expect(s.gate.view()).toEqual({ at: 'stopped', why: UNREACHABLE })
  }
})

test('a ticket answered 401 while the page joins ends the session, said so', async () => {
  const s = await signedIn(() => Promise.resolve([DESK]))
  const reached: Reach[] = []
  const gate = s.withDeps({
    enroll: async ({ reach }) => {
      reached.push(reach)
      if (!('account' in reach)) throw new Error('the page held a token')
      service(s).signedIn = false
      await reach.account.ticket({ purpose: 'enroll' })
      return 'joined'
    },
  })
  await gate.open()
  expect(gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: ENDED })
  expect(reached).toHaveLength(1)
})

/** The gate's words for each `?signin=` the service may send, and for codes it never sends. */
const ANSWERS: readonly (readonly [string, string | null])[] = [
  ['access_denied', 'Signing in was cancelled.'],
  ['forged', 'That sign-in was not started on this page. Try again.'],
  ['failed', 'Signing in did not work. Try again.'],
  ['error', 'Signing in did not work. Try again.'],
  ['temporarily_unavailable', 'Signing in did not work. Try again.'],
  ['%3Cscript%3E', 'Signing in did not work. Try again.'],
  ['login_required', null],
  ['interaction_required', null],
]

test('an answer in the address is read against the contract’s codes; any other is a failure', async () => {
  for (const [code, refused] of ANSWERS) {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
    const gate = new AccountGate({ ...s.deps, href: () => `http://127.0.0.1:5312/?signin=${code}` })
    await gate.open()
    expect(gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused })
    // Read from the address alone: nothing was asked of the service.
    expect(service(s).asked).toEqual([])
  }
})

test('Sign Out is the service’s, asked as the page’s own; the ways in come back', async () => {
  const s = await signedIn(() => Promise.resolve([DESK]))
  await s.gate.open()
  expect(s.gate.view()).toEqual({ at: 'open' })
  await s.gate.signOut()
  const out = service(s).asked.find((one) => one.path === '/signout')
  expect(out?.init.method).toBe('POST')
  expect(new Headers(out?.init.headers).get('x-localix-code')).toBe('1')
  expect(s.gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
  expect(s.deps.account.profile()).toBeNull()
})

test('a refusal says its code alone, as the relay’s do', async () => {
  const s = await signedIn(() => Promise.resolve([DESK]))
  service(s).next.set('/ticket', [{ status: 403, body: { error: 'untrusted', ticket: 'x' } }])
  await s.gate.open()
  const opened = await s.gate.ready
  const reach = opened.session.reach()
  if (!('account' in reach)) throw new Error('the page held a token')
  const error = await reach.account.ticket({ purpose: 'enroll' }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(RelayError)
  expect((error as RelayError).message).toBe('relay 403: untrusted')
})

test('a sign-out the service does not answer leaves the session, and says so', async () => {
  const s = await signedIn(() => Promise.resolve([DESK]))
  await s.gate.open()
  service(s).next.set('/signout', [{ status: 503, body: { error: 'unavailable' } }])
  await s.gate.signOut()
  expect(s.gate.view()).toEqual({
    at: 'stopped',
    why: 'You are still signed in: signing out did not go through. Try again.',
  })
  expect(service(s).signedIn).toBe(true)
  expect(s.deps.account.profile()).not.toBeNull()
  await s.gate.signOut()
  expect(s.gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
  expect(service(s).signedIn).toBe(false)
})

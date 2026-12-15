/**
 * The way in as plain values: signed out shows the ways; a way starts its sign-in; back from the
 * issuer the machines are listed and this browser enrolled, its code shown as it comes; a step
 * that does not go stops with a sentence and waits for Try Again or Sign Out, or for the page to
 * be woken (the network back, the page shown again) where it was out of reach; a token the relay
 * refuses is asked anew, and a session the account no longer holds goes back to the ways in.
 */
import { expect, test } from 'bun:test'

import type { Enrolled } from '@localix-code/transport-relay'

import type { AccountMachine } from '../src/host/account-machines.ts'
import { MachinesError } from '../src/host/account-machines.ts'
import type { GateDeps, GateView } from '../src/host/account-gate.ts'
import { AccountGate } from '../src/host/account-gate.ts'
import { fakeIssuer, issuerDeps, memoryStore } from './support/issuer.ts'

const ORIGIN = 'http://127.0.0.1:5312'
const UNREACHABLE = 'Your Localix Account can’t be reached right now.'
const DESK: AccountMachine = {
  device: 'a'.repeat(32),
  name: 'desk',
  hostname: 'd',
  version: '1',
  since: 1,
}

function setUp(machines: () => Promise<readonly AccountMachine[]>, joined: Enrolled = 'joined') {
  const issuer = fakeIssuer()
  const clock = { now: 0, due: null }
  const session = issuerDeps(issuer, memoryStore(), clock, [])
  const seen: GateView[] = []
  const went: string[] = []
  let href = `${ORIGIN}/`
  const deps: GateDeps = {
    session,
    origin: ORIGIN,
    href: () => href,
    go: (address) => went.push(address),
    machines: () => machines(),
    enroll: ({ show }) => {
      show(482_913)
      return Promise.resolve(joined)
    },
  }
  const gate = new AccountGate(deps)
  gate.subscribe((view) => seen.push(view))
  const back = () => {
    const state = new URL(went.at(-1) ?? '').searchParams.get('state') ?? ''
    href = `${ORIGIN}/?code=c1&state=${state}`
  }
  const forge = () => {
    href = `${ORIGIN}/?code=c1&state=not-this-one`
  }
  return { gate, seen, went, back, forge, deps, issuer }
}

test('signed out shows the ways; a way leaves for the issuer with its provider', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  await s.gate.open()
  expect(s.gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
  await s.gate.start('github')
  expect(new URL(s.went[0] ?? '').searchParams.get('provider')).toBe('github')
})

test('gone to the browser, the gate waits; back with no answer, the ways in come by themselves', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  let woken: (() => void) | null = null
  const gate = new AccountGate({
    ...s.deps,
    wake: (again) => {
      woken = again
      return () => (woken = null)
    },
  })
  await gate.open()
  await gate.start('github')
  expect(s.went).toHaveLength(1)
  expect(gate.view()).toEqual({ at: 'working', away: true })
  ;(woken as unknown as () => void)()
  expect(gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
  expect(woken).toBeNull()
  // A late answer from the browser still completes the sign-in.
  s.back()
  await gate.open()
  expect(gate.view()).toEqual({ at: 'open' })
})

test('back from the issuer: machines, the code as it comes, then open', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  await s.gate.start('github')
  s.back()
  await s.gate.open()
  const ats = s.seen.map((v) => (v.at === 'enrol' ? `enrol:${String(v.code)}` : v.at))
  expect(ats).toEqual(['working', 'working', 'working', 'enrol:null', 'enrol:482913', 'open'])
  const opened = await s.gate.ready
  expect(opened.machines).toEqual([DESK])
  expect(opened.session.scope[1]).toBe('person-1')
})

test('signed in, the window opens at once: this device joins the account behind it', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const asked: { let_in: (joined: Enrolled) => void } = { let_in: () => undefined }
  const gate = new AccountGate({
    ...s.deps,
    enroll: ({ show }) => {
      show(482_913)
      return new Promise((done) => (asked.let_in = done))
    },
  })
  await gate.start('github')
  s.back()
  const pass = gate.open()
  // The machines are the window's before any device let this one in.
  const opened = await gate.ready
  expect(opened.machines).toEqual([DESK])
  expect(gate.view()).toEqual({ at: 'enrol', code: 482_913, on: ['desk'] })
  // A machine's connection waits for this device to be in the log.
  let inLog = false
  void gate.joined.then(() => (inLog = true))
  await Promise.resolve()
  expect(inLog).toBe(false)
  asked.let_in('joined')
  await pass
  expect(gate.view()).toEqual({ at: 'open' })
  await gate.joined
  expect(inLog).toBe(true)
})

test('an account with no machine opens with none: nothing to enrol in, never a block', async () => {
  let enrolled = 0
  const s = setUp(() => Promise.resolve([]))
  const gate = new AccountGate({
    ...s.deps,
    enroll: () => {
      enrolled += 1
      return Promise.resolve('joined')
    },
  })
  await gate.start('github')
  s.back()
  await gate.open()
  expect(gate.view()).toEqual({ at: 'open' })
  expect((await gate.ready).machines).toEqual([])
  expect(enrolled).toBe(0)
})

test('an account whose machines are all off says which, from its log', async () => {
  const s = setUp(() => Promise.resolve([]))
  const gate = new AccountGate({
    ...s.deps,
    offline: () => Promise.resolve(["okak's MacBook Pro"]),
  })
  await gate.start('github')
  s.back()
  await gate.open()
  const opened = await gate.ready
  expect(opened.machines).toEqual([])
  expect(opened.offline).toEqual(["okak's MacBook Pro"])
})

test('a step that does not go stops with a sentence; Try Again goes on from there', async () => {
  let listed: readonly AccountMachine[] | null = null
  const s = setUp(() =>
    listed === null ? Promise.reject(new Error('down')) : Promise.resolve(listed),
  )
  await s.gate.start('github')
  s.back()
  await s.gate.open()
  expect(s.gate.view()).toEqual({
    at: 'stopped',
    why: UNREACHABLE,
  })
  listed = [DESK]
  await s.gate.retry()
  expect(s.gate.view()).toEqual({ at: 'open' })
})

test('an enrolment that ends says how, and Sign Out goes back to the ways', async () => {
  const s = setUp(() => Promise.resolve([DESK]), 'mismatch')
  await s.gate.start('github')
  s.back()
  await s.gate.open()
  expect(s.gate.view()).toEqual({
    at: 'stopped',
    why: 'The codes did not match. Try again and check the code on both.',
  })
  await s.gate.signOut()
  expect(s.gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
})

test('an answer for another sign-in is refused in words and the ways are shown again', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  await s.gate.start('github')
  s.forge()
  await s.gate.open()
  expect(s.gate.view()).toEqual({
    at: 'sign_in',
    ways: ['github'],
    refused: 'That sign-in was not started on this page. Try again.',
  })
})

test('a sign-in whose account service does not answer stops in words, and the page stays', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const gate = new AccountGate({ ...s.deps, probe: () => Promise.resolve(false) })
  await gate.start()
  expect(gate.view()).toEqual({ at: 'stopped', why: UNREACHABLE })
  expect(s.went).toEqual([])
})

test('with no way named the issuer offers its own choice', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  await s.gate.start()
  expect(new URL(s.went[0] ?? '').searchParams.has('provider')).toBe(false)
})

test('out of reach, the gate tries again as the page is woken, and stops listening once in', async () => {
  let down = true
  const s = setUp(() => (down ? Promise.reject(new TypeError('network')) : Promise.resolve([DESK])))
  let woken: (() => void) | null = null
  let listening = 0
  const gate = new AccountGate({
    ...s.deps,
    wake: (again) => {
      woken = again
      listening += 1
      return () => (listening -= 1)
    },
  })
  await gate.start('github')
  s.back()
  await gate.open()
  expect(gate.view()).toEqual({ at: 'stopped', why: UNREACHABLE, resumes: true })
  expect(listening).toBe(1)
  down = false
  const joined = new Promise<void>((done) => gate.subscribe((view) => view.at === 'open' && done()))
  ;(woken as unknown as () => void)()
  await joined
  expect(gate.view()).toEqual({ at: 'open' })
  expect(listening).toBe(0)
})

test('a token the relay refuses is asked anew, not called out of reach', async () => {
  let calls = 0
  const s = setUp(() =>
    calls++ === 0 ? Promise.reject(new MachinesError(401)) : Promise.resolve([DESK]),
  )
  await s.gate.start('github')
  s.back()
  await s.gate.open()
  expect(s.gate.view()).toEqual({ at: 'open' })
  expect(calls).toBe(2)
})

test('a session the account no longer holds goes back to the ways in, saying so', async () => {
  const s = setUp(() => {
    // The relay refuses the token, and the issuer the session it would be asked anew with.
    s.issuer.answers.push({ status: 400, body: { error: 'invalid_grant' } })
    return Promise.reject(new MachinesError(401))
  })
  await s.gate.start('github')
  s.back()
  await s.gate.open()
  expect(s.gate.view()).toEqual({
    at: 'sign_in',
    ways: ['github'],
    refused: 'Your sign-in has ended. Sign in again.',
  })
})

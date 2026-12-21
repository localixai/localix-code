/**
 * The way in as plain values: signed out shows the ways; a way starts its sign-in; back from the
 * issuer the machines are listed and this browser enrolled, its code shown as it comes; a step
 * that does not go stops with a sentence and waits for Try Again or Sign Out, or for the page to
 * be woken (the network back, the page shown again) where it was out of reach; a token the relay
 * refuses is asked anew, and a session the account no longer holds goes back to the ways in.
 * Signed out and in again, what a connection waits for (`ready`, `joined`) is the new session's.
 * Each is run over both ways to the account (`PATHS`: a page that holds its tokens, and the Web
 * through its session service) but those of the bearer alone. Joining and the quiet sign-in are
 * `account-gate-join.test.ts`'s; the session service's own refusals `account-gate-service.test.ts`'s.
 */
import { expect, test } from 'bun:test'

import type { Enrolled } from '@localix-code/transport-relay'

import type { Computer } from '@localix-code/contracts'
import { ComputersError } from '../src/host/account-computers.ts'
import { AccountGate } from '../src/host/account-gate.ts'
import type { Made } from './support/gate.ts'
import { DESK, ENDED, PATHS, setUp, UNREACHABLE } from './support/gate.ts'

/** The cases run over each way to the account, by the way's set-up (`made`). */
const SHARED: Readonly<Record<string, (made: Made) => Promise<void>>> = {
  'signed out shows the ways; a way leaves for the issuer with its provider': async (made) => {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
    await s.gate.open()
    expect(s.gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
    await s.gate.start('github')
    expect(s.params(0).get('provider')).toBe('github')
  },

  'gone to the browser, the gate waits; back with no answer, the ways in come by themselves':
    async (made) => {
      const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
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
    },

  'back from the issuer: machines, the code as it comes, then open': async (made) => {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
    await s.gate.start('github')
    s.back()
    await s.gate.open()
    const ats = s.seen.map((v) => (v.at === 'enrol' ? `enrol:${String(v.code)}` : v.at))
    expect(ats).toEqual([
      'working',
      'working',
      'working',
      'checking',
      'enrol:null',
      'enrol:482913',
      'open',
    ])
    const opened = await s.gate.ready
    expect(opened.computers).toEqual([DESK])
    expect(opened.session.scope[1]).toBe('person-1')
  },

  'signed in, the window opens at once: this device joins the account behind it': async (made) => {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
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
    expect(opened.computers).toEqual([DESK])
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
  },

  'an account with no machine opens with none: nothing to enrol in, never a block': async (
    made,
  ) => {
    let enrolled = 0
    const s = setUp(() => Promise.resolve([]), 'joined', made)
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
    expect((await gate.ready).computers).toEqual([])
    expect(enrolled).toBe(0)
  },

  'a computer that admits by the account is reached as it is: no code, no request': async (
    made,
  ) => {
    let enrolled = 0
    const studio = { ...DESK, admission: 'account' as const }
    const s = setUp(() => Promise.resolve([studio]), 'joined', made)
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
    expect((await gate.ready).computers).toEqual([studio])
    expect(enrolled).toBe(0)
  },

  'computers away, even ones that admit by the log, ask nothing: they are listed, said away':
    async (made) => {
      let enrolled = 0
      const away = { ...DESK, online: false, noise: null, since: null }
      const s = setUp(() => Promise.resolve([away]), 'joined', made)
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
      const opened = await gate.ready
      expect(opened.computers).toEqual([away])
      expect(gate.view()).toEqual({ at: 'open' })
      expect(enrolled).toBe(0)
    },

  'a step that does not go stops with a sentence; Try Again goes on from there': async (made) => {
    let listed: readonly Computer[] | null = null
    const s = setUp(
      () => (listed === null ? Promise.reject(new Error('down')) : Promise.resolve(listed)),
      'joined',
      made,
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
  },

  'an enrolment that ends says how, and Sign Out goes back to the ways': async (made) => {
    const s = setUp(() => Promise.resolve([DESK]), 'mismatch', made)
    await s.gate.start('github')
    s.back()
    await s.gate.open()
    expect(s.gate.view()).toEqual({
      at: 'refused',
      why: 'The codes did not match. Try again and check the code on both.',
    })
    await s.gate.signOut()
    expect(s.gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
  },

  'an answer for another sign-in is refused in words and the ways are shown again': async (
    made,
  ) => {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
    await s.gate.start('github')
    s.forge()
    await s.gate.open()
    expect(s.gate.view()).toEqual({
      at: 'sign_in',
      ways: ['github'],
      refused: 'That sign-in was not started on this page. Try again.',
    })
  },

  'a sign-in whose account service does not answer stops in words, and the page stays': async (
    made,
  ) => {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
    const gate = new AccountGate({ ...s.deps, probe: () => Promise.resolve(false) })
    await gate.start()
    expect(gate.view()).toEqual({ at: 'stopped', why: UNREACHABLE })
    expect(s.went).toEqual([])
  },

  'signed out and in again, the window is made with the new session, never the first': async (
    made,
  ) => {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
    await s.gate.start('github')
    s.back()
    await s.gate.open()
    const first = await s.gate.ready
    expect((await s.gate.joined).session).toBe(first.session)
    await s.gate.signOut()
    await s.gate.start('github')
    s.back()
    await s.gate.open()
    expect(s.gate.view()).toEqual({ at: 'open' })
    const again = await s.gate.ready
    expect(again.session).not.toBe(first.session)
    expect(again).toBe(s.gate.current() as typeof again)
    expect((await s.gate.joined).session).toBe(again.session)
  },

  'with no way named the issuer offers its own choice': async (made) => {
    const s = setUp(() => Promise.resolve([DESK]), 'joined', made)
    await s.gate.start()
    expect(s.params(0).has('provider')).toBe(false)
  },

  'out of reach, the gate tries again as the page is woken, and stops listening once in': async (
    made,
  ) => {
    let down = true
    const s = setUp(
      () => (down ? Promise.reject(new TypeError('network')) : Promise.resolve([DESK])),
      'joined',
      made,
    )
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
    const joined = new Promise<void>((done) =>
      gate.subscribe((view) => view.at === 'open' && done()),
    )
    ;(woken as unknown as () => void)()
    await joined
    expect(gate.view()).toEqual({ at: 'open' })
    expect(listening).toBe(0)
  },
}

for (const { name, made } of PATHS)
  for (const [title, run] of Object.entries(SHARED)) test(`${name}: ${title}`, () => run(made))

test('a token the relay refuses is asked anew, not called out of reach', async () => {
  let calls = 0
  const s = setUp(() =>
    calls++ === 0 ? Promise.reject(new ComputersError(401)) : Promise.resolve([DESK]),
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
    s.issuer?.answers.push({ status: 400, body: { error: 'invalid_grant' } })
    return Promise.reject(new ComputersError(401))
  })
  await s.gate.start('github')
  s.back()
  await s.gate.open()
  expect(s.gate.view()).toEqual({
    at: 'sign_in',
    ways: ['github'],
    refused: ENDED,
  })
})

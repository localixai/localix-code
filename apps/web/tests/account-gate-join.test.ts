/**
 * The gate behind the open window: nothing is asked of the person before a request really goes
 * out; a device not let in is `refused` with its own reason (a kept log that no longer matches
 * starts over); a fresh token the relay refuses is out of reach, never a sign-out; and a tab with
 * no session, in a browser that signed in before, signs in with nothing shown.
 */
import { expect, test } from 'bun:test'

import { AccountGate } from '../src/host/account-gate.ts'
import { MachinesError } from '../src/host/account-machines.ts'
import { DESK, ORIGIN, setUp, UNREACHABLE } from './support/gate.ts'

test('a device the account’s log already holds is asked nothing: checked, then open', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const gate = new AccountGate({ ...s.deps, enroll: () => Promise.resolve('joined') })
  const seen: string[] = []
  gate.subscribe((view) => seen.push(view.at))
  await gate.start('github')
  s.back()
  await gate.open()
  expect(seen).not.toContain('enrol')
  expect(seen.slice(-2)).toEqual(['checking', 'open'])
})

test('a kept log that no longer matches the account’s is said so, and asking again starts it over', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  class Kept extends Error {}
  let conflict = true
  const over: string[] = []
  const gate = new AccountGate({
    ...s.deps,
    enroll: () => (conflict ? Promise.reject(new Kept()) : Promise.resolve('joined')),
    kept: {
      conflicts: (error) => error instanceof Kept,
      startOver: (scope) => {
        over.push(scope[1])
        conflict = false
        return Promise.resolve()
      },
    },
  })
  await gate.start('github')
  s.back()
  await gate.open()
  const view = gate.view()
  expect(view.at === 'refused' && view.over).toBe(true)
  await gate.retry()
  expect(over).toEqual(['person-1'])
  expect(gate.view()).toEqual({ at: 'open' })
})

test('an enrolment the relay never took says the relay, not a closed connection', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const gate = new AccountGate({
    ...s.deps,
    enroll: () => Promise.reject(new TypeError('network')),
  })
  await gate.start('github')
  s.back()
  await gate.open()
  expect(gate.view()).toEqual({
    at: 'refused',
    why: 'The relay could not be reached to ask. Check the connection, then ask again.',
  })
})

test('a fresh token the relay still refuses is out of reach, never a sign-out', async () => {
  const s = setUp(() => Promise.reject(new MachinesError(401)))
  await s.gate.start('github')
  s.back()
  await s.gate.open()
  expect(s.gate.view()).toEqual({ at: 'stopped', why: UNREACHABLE })
})

function quiet(s: ReturnType<typeof setUp>, may: boolean) {
  const flags = { tried: 0, known: [] as boolean[] }
  const gate = new AccountGate({
    ...s.deps,
    silent: {
      may: () => may && flags.tried === 0,
      tried: () => (flags.tried += 1),
      known: (is) => flags.known.push(is),
    },
  })
  return { gate, flags }
}

test('a tab with no session in a browser that signed in before signs in with nothing shown', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const { gate, flags } = quiet(s, true)
  await gate.open()
  expect(new URL(s.went[0] ?? '').searchParams.get('prompt')).toBe('none')
  expect(flags.tried).toBe(1)
  expect(gate.view()).toEqual({ at: 'working' })
  s.back()
  await gate.open()
  expect(gate.view()).toEqual({ at: 'open' })
  expect(flags.known).toEqual([true])
})

test('an issuer that needs a press answers the quiet sign-in with the ways in, nothing said', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const { gate } = quiet(s, true)
  await gate.open()
  const state = new URL(s.went[0] ?? '').searchParams.get('state') ?? ''
  const back = new AccountGate({
    ...s.deps,
    href: () => `${ORIGIN}/?error=login_required&state=${state}`,
  })
  await back.open()
  expect(back.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
  expect(s.went).toHaveLength(1)
})

test('a browser never signed in, or signed out, is never taken to the issuer by itself', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const { gate, flags } = quiet(s, false)
  await gate.open()
  expect(s.went).toEqual([])
  expect(gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
  await gate.signOut()
  expect(flags.known).toEqual([false])
})

test('a browser signed in is known at once, before any machine lets it in', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const flags: boolean[] = []
  const gate = new AccountGate({
    ...s.deps,
    // Asked, and never answered: the browser waits to be let in.
    enroll: ({ asking }) => {
      asking()
      return new Promise(() => undefined)
    },
    silent: { may: () => false, tried: () => undefined, known: (is) => flags.push(is) },
  })
  await gate.start('github')
  s.back()
  void gate.open()
  await gate.ready
  expect(flags).toEqual([true])
})

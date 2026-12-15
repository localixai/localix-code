/**
 * The page's own Localix Account as the window shows it: signed out with what stopped the last
 * sign-in, quiet while a kept session is read, signed in by the name UserInfo gave, the code to
 * approve while this browser joins, the account service not answering said as a problem; and the
 * machine's own account in the window's view replaced by the page's, its join requests kept.
 */
import { expect, test } from 'bun:test'

import type { HostMessage, LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'

import { accountLens, accountViewOf } from '../src/host/account-view.ts'
import type { Profile } from '../src/host/profile.ts'

const ANA: Profile = { name: 'Ana', email: 'ana@example.com', login: 'ana', picture: null }
const ISSUER = 'http://localhost:8787'
const at = (view: Parameters<typeof accountViewOf>[0]['view'], over = {}) =>
  accountViewOf({ view, profile: null, asked: false, issuer: ISSUER, ...over })

test('signed out, with why the last sign-in did not go', () => {
  const out = at({ at: 'sign_in', ways: ['github'], refused: 'Signing in was cancelled.' })
  expect(out.state).toBe('signedOut')
  expect(out.problem).toBe('Signing in was cancelled.')
  expect(out).not.toBe(NO_ACCOUNT)
})

test('a kept session being read is quiet, or names the person kept', () => {
  expect(at({ at: 'working' })).toBe(NO_ACCOUNT)
  expect(at({ at: 'working' }, { asked: true }).state).toBe('signingIn')
  const kept = at({ at: 'working' }, { profile: ANA })
  expect(kept.state).toBe('signedIn')
  expect(kept.name).toBe('Ana')
})

test('in: who, the account page at its issuer; joining: the code to approve, spaced', () => {
  const open = at({ at: 'open' }, { profile: ANA })
  expect([open.state, open.email, open.issuer, open.problem]).toEqual([
    'signedIn',
    'ana@example.com',
    ISSUER,
    null,
  ])
  expect(at({ at: 'enrol', code: 4_913, on: ['desk'] }, { profile: ANA }).joining).toEqual({
    code: '004 913',
  })
  expect(at({ at: 'enrol', code: null, on: ['desk'] }, { profile: ANA }).joining).toEqual({
    code: null,
  })
})

test('the account not answering is a problem said quietly, the person still named', () => {
  const why = 'The account service or its relay cannot be reached. Try again.'
  const down = at({ at: 'stopped', why }, { profile: ANA })
  expect([down.state, down.name, down.problem]).toEqual(['signedIn', 'Ana', why])
  expect(at({ at: 'stopped', why }).state).toBe('signedOut')
})

test('the machine’s account in the window is the page’s; its join requests stay', () => {
  let page: LocalixAccountView = at({ at: 'sign_in', ways: [], refused: null })
  const heard = new Set<() => void>()
  const posted: HostMessage[] = []
  const lens = accountLens(
    {
      view: () => page,
      subscribe: (listener) => {
        heard.add(listener)
        return () => heard.delete(listener)
      },
    },
    (message) => posted.push(message),
  )
  const request = { rid: 'r1', name: 'Phone', platform: 'android', ready: false }
  const machine = {
    ...NO_ACCOUNT,
    state: 'signedIn' as const,
    name: 'Desk owner',
    requests: [request],
  }
  lens.post({ type: 'ops', ops: [{ op: 'account', account: machine }] })
  lens.post({ type: 'show', screen: 'history' })
  const first = posted[0]
  if (first?.type !== 'ops' || first.ops[0]?.op !== 'account') throw new Error('no account op')
  expect(first.ops[0].account.state).toBe('signedOut')
  expect(first.ops[0].account.name).toBeNull()
  expect(first.ops[0].account.requests).toEqual([request])
  expect(posted[1]).toEqual({ type: 'show', screen: 'history' })
  page = at({ at: 'open' }, { profile: ANA })
  for (const listener of heard) listener()
  const told = posted[2]
  if (told?.type !== 'ops' || told.ops[0]?.op !== 'account') throw new Error('not told')
  expect(told.ops[0].account.name).toBe('Ana')
  expect(told.ops[0].account.requests).toEqual([request])
})

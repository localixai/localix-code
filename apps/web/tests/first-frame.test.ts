/**
 * What a host that signs in first draws as the account's pass goes (`first-frame.ts`): never a
 * waiting sentence. A device most likely signed in (it signed in before and did not sign out, or
 * it is back from leaving to sign in) draws the window's skeleton until the window is made; one
 * that is not draws the ways in at once, the account asked behind them. A signed-out answer is
 * the ways in, a stop says why, and the person's own browser finishing a sign-in says so.
 */
import { expect, test } from 'bun:test'

import type { GateView } from '../src/host/account-gate.ts'
import { firstFrame } from '../src/window/first-frame.ts'

const WAYS: GateView = { at: 'sign_in', ways: ['github'], refused: null }
const WORKING: GateView = { at: 'working' }
const AWAY: GateView = { at: 'working', away: true }
const STOPPED: GateView = { at: 'stopped', why: 'Out of reach.' }
const fresh = { made: false, expected: false, waysShown: false }
const known = { ...fresh, expected: true }

test('a device signed in before draws the window, as a skeleton, from its first frame', () => {
  expect(firstFrame(WORKING, known)).toBe('skeleton')
  // Signed in, the window still being made: the skeleton stands until it is.
  for (const at of ['checking', 'open'] as const) expect(firstFrame({ at }, known)).toBe('skeleton')
  expect(firstFrame({ at: 'enrol', code: null, on: ['desk'] }, fresh)).toBe('skeleton')
  expect(firstFrame({ at: 'checking' }, { ...known, made: true })).toBe('window')
})

test('a device never signed in draws the ways in at once, and keeps them while it asks', () => {
  expect(firstFrame(WORKING, fresh)).toBe('ways')
  expect(firstFrame(WAYS, fresh)).toBe('ways')
  // Once the ways were drawn, a press on one (the gate working again) does not swap them away.
  expect(firstFrame(WORKING, { ...known, waysShown: true })).toBe('ways')
})

test('signed out, stopped, or finishing in the browser: the gate says which', () => {
  expect(firstFrame(WAYS, known)).toBe('ways')
  // A window made gives way to the ways in once the account says signed out.
  expect(firstFrame(WAYS, { ...known, made: true })).toBe('ways')
  expect(firstFrame(STOPPED, known)).toBe('gate')
  expect(firstFrame(STOPPED, { ...known, made: true })).toBe('window')
  expect(firstFrame(AWAY, known)).toBe('gate')
})

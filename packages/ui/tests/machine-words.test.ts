/**
 * How a machine's link reads: a machine that answers is Running, unless it gave this device no
 * role, which says so and where a role is given; a machine afar that does not answer says the
 * account's wait or refusal rather than "Connecting…".
 */
import { expect, test } from 'bun:test'

import type { ViewState } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { machineSaid } from '../src/home/machine-words.ts'

const at = (over: Partial<ViewState['connection']>, account = NO_ACCOUNT): ViewState => ({
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, ...over },
  account,
})

test('a machine that answers and gave this device a role is Running', () => {
  expect(machineSaid(at({ phase: 'ready' }), true)).toMatchObject({ name: 'Running', waits: false })
})

test('a machine that gave this device no role says so, and where one is given', () => {
  const said = machineSaid(at({ phase: 'ready', noRole: true }), true)
  expect(said.name).toBe('Not allowed yet')
  expect(said.said).toBe(
    'A device that manages this computer gives this one its role, in its Devices.',
  )
  expect(said.waits).toBe(true)
  // The same on the machine's own computer: the role is the machine's word, not the link's.
  expect(machineSaid(at({ phase: 'ready', noRole: true }), false).name).toBe('Not allowed yet')
})

test('a machine afar that does not answer says the account’s wait, not Connecting', () => {
  const joining = { ...NO_ACCOUNT, state: 'signedIn' as const, joining: { code: null } }
  expect(machineSaid(at({ phase: 'starting' }, joining), true).name).toBe('Waiting for approval')
  expect(machineSaid(at({ phase: 'starting' }), true).name).toBe('Connecting…')
})

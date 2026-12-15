/**
 * The setting "Allow Agents to Use Chrome" (`agentChrome`): off until the person turns it on, kept
 * on this device beside Agent access. Its row is drawn in Settings by its own change.
 */
import { afterAll, expect, test } from 'bun:test'

import { preferences, setPreference } from '../src/lib/preferences.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

test('is off by default and kept once chosen, apart from Agent access', () => {
  expect(preferences().agentChrome).toBe(false)
  setPreference('agentChrome', true)
  expect(preferences().agentChrome).toBe(true)
  expect(preferences().agentAccess).toBe(true)
  setPreference('agentChrome', false)
  expect(preferences().agentChrome).toBe(false)
})

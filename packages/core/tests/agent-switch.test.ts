/**
 * Switching an agent's account: one act that signs the agent out and, when the daemon answers
 * that sign-out, begins its sign-in by the way the person has (from the answer, never a wait).
 * A sign-out refused begins nothing.
 */
import { describe, expect, test } from 'bun:test'

import { harnessId } from '@localix-code/contracts'

import { Driver, must } from './support/driver.ts'

const CLAUDE = must(harnessId('claude-acp'))
const META = { _meta: { 'ai.localix/harness': { id: 'claude-acp' } } }

describe('switching an agent’s account', () => {
  test('signs out first, and only the sign-out’s answer begins the sign-in by its way', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agent.switch', id: CLAUDE, method: 'browser' })
    expect(driver.last('auth/logout')?.params).toEqual(META)
    expect(driver.count('auth/login')).toBe(0)
    expect(driver.view.agents.busy[CLAUDE]).toBe('signout')
    driver.answer('auth/logout', {})
    expect(driver.last('auth/login')?.params).toEqual({ methodId: 'browser', ...META })
    expect(driver.view.agents.busy[CLAUDE]).toBe('signin')
  })

  test('a sign-out refused begins no sign-in and says why', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agent.switch', id: CLAUDE, method: 'browser' })
    driver.fail('auth/logout', -32000, 'not allowed')
    expect(driver.count('auth/login')).toBe(0)
    expect(driver.view.agents.busy[CLAUDE]).toBeUndefined()
    expect(driver.view.agents.failed).toEqual({
      id: CLAUDE,
      action: 'signout',
      message: 'not allowed',
    })
  })

  test('a plain sign-out begins nothing after it', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agent.signout', id: CLAUDE })
    driver.answer('auth/logout', {})
    expect(driver.count('auth/login')).toBe(0)
  })
})

/**
 * This computer's remote access (TERM-150), as the core reads it from the account's snapshot and
 * turns it on and off: absent where localixd does not say it; on or off with what its link is
 * doing, a word it does not know read as offline; a change told shows at once; the person's
 * switch is sent to localixd and shows as asked until localixd answers, and a refusal is said and
 * the snapshot read again.
 */
import { describe, expect, test } from 'bun:test'

import type { LocalixAccountView } from '@localix-code/contracts'

import { Driver, plain } from './support/driver.ts'

const account = (driver: Driver) => plain(driver.replayed().account) as LocalixAccountView

const ANA = { issuer: 'https://id.localix.ai', subject: 's1', email: 'ana@example.com' }

function signedIn(more: object): Driver {
  const driver = new Driver().ready()
  driver.answer('_ai.localix/auth/status', { state: 'signedIn', account: ANA, ...more })
  return driver
}

describe('remote access', () => {
  test('a localixd that does not say it has none to show', () => {
    expect(account(signedIn({})).remote).toBeNull()
  })

  test('on or off, with what the link is doing, as the snapshot says', () => {
    expect(account(signedIn({ remote: 'off', link: 'offline' })).remote).toEqual({
      on: false,
      link: 'offline',
    })
    expect(account(signedIn({ remote: 'on', link: 'connected' })).remote).toEqual({
      on: true,
      link: 'connected',
    })
    expect(account(signedIn({ remote: 'on', link: 'accountUnsupported' })).remote).toEqual({
      on: true,
      link: 'unsupported',
    })
  })

  test('a word it does not know reads as off and offline', () => {
    expect(account(signedIn({ remote: 'later', link: 'sideways' })).remote).toEqual({
      on: false,
      link: 'offline',
    })
  })

  test('a change told shows at once', () => {
    const driver = signedIn({ remote: 'off', link: 'offline' })
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/auth/changed',
      params: { state: 'signedIn', account: ANA, remote: 'on', link: 'connecting' },
    })
    expect(account(driver).remote).toEqual({ on: true, link: 'connecting' })
  })

  test('the switch is sent to localixd and shows as asked', () => {
    const driver = signedIn({ remote: 'off', link: 'offline' })
    driver.intent({ type: 'remote.set', on: true })
    expect(driver.last('_ai.localix/remote/set')?.params).toEqual({ on: true })
    expect(account(driver).remote).toEqual({ on: true, link: 'connecting' })
    driver.intent({ type: 'remote.set', on: false })
    expect(driver.last('_ai.localix/remote/set')?.params).toEqual({ on: false })
    expect(account(driver).remote).toEqual({ on: false, link: 'offline' })
  })

  test('a refusal is said and the snapshot read again', () => {
    const driver = signedIn({ remote: 'off', link: 'offline' })
    driver.intent({ type: 'remote.set', on: true })
    const asked = driver.count('_ai.localix/auth/status')
    const effects = driver.fail('_ai.localix/remote/set', -32003, 'Only this computer may')
    expect(effects.some((effect) => effect.kind === 'notify')).toBe(true)
    expect(driver.count('_ai.localix/auth/status')).toBe(asked + 1)
  })
})

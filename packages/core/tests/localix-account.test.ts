/**
 * The Localix Account on the localixd screen: the sign-in and the account's devices asked once
 * the daemon is ready and followed as it tells; a sign-in begun shows its page and code; a new
 * device asking to join is shown, asked again for its code, approved with the six digits or
 * denied, and gone once answered; a device removed or renamed shows as localixd answers; a
 * refused act is said and its request gone; an account that cannot be read is said as read.
 */
import { describe, expect, test } from 'bun:test'

import type { LocalixAccountView } from '@localix-code/contracts'

import { Driver, plain } from './support/driver.ts'

const account = (driver: Driver) => plain(driver.replayed().account) as LocalixAccountView

const X1 = '1'.repeat(32)
const X2 = '2'.repeat(32)

const ANA = { issuer: 'https://id.localix.ai', subject: 's1', email: 'ana@example.com' }

const TRUST = {
  standing: 'member',
  device: 'a'.repeat(32),
  seq: 2,
  fingerprint: '4F2A-91C3-07BE-D58E',
  devices: [
    { device: 'a'.repeat(32), name: 'Mac', platform: 'macos', added: 1, this: true },
    { device: 'b'.repeat(32), name: 'box', platform: 'linux', added: 2, this: false },
  ],
  enrollKeys: [],
}

const REQUEST = { rid: 'r'.repeat(22), device: 'c'.repeat(32), name: 'iPhone', platform: 'ios' }

function note(driver: Driver, method: string, params: unknown) {
  return driver.line({ jsonrpc: '2.0', method, params })
}

function signedIn(): Driver {
  const driver = new Driver().ready()
  driver.answer('_ai.localix/auth/status', { state: 'signedIn', account: ANA })
  driver.answer('_ai.localix/trust/state', TRUST)
  driver.answer('_ai.localix/trust/requests', { requests: [] })
  return driver
}

describe('the Localix Account', () => {
  test('the sign-in and the devices are asked once ready and shown as answered', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/auth/status')).toBe(1)
    expect(driver.count('_ai.localix/trust/state')).toBe(1)
    expect(driver.count('_ai.localix/trust/requests')).toBe(1)
    driver.answer('_ai.localix/auth/status', { state: 'signedIn', account: ANA })
    driver.answer('_ai.localix/trust/state', TRUST)
    const now = account(driver)
    expect(now.state).toBe('signedIn')
    expect(now.email).toBe('ana@example.com')
    expect(now.standing).toBe('member')
    expect(now.fingerprint).toBe('4F2A-91C3-07BE-D58E')
    expect(now.devices).toEqual([
      { id: 'a'.repeat(32), name: 'Mac', platform: 'macos', here: true },
      { id: 'b'.repeat(32), name: 'box', platform: 'linux', here: false },
    ])
  })

  test('an account that cannot be read is said as read, so the page offers Sign In', () => {
    const driver = new Driver().ready()
    expect(driver.posted().filter((op) => op.op === 'account')).toEqual([])
    driver.fail('_ai.localix/auth/status', -32603, 'the store is locked')
    const said = driver.posted().filter((op) => op.op === 'account')
    expect(said).toHaveLength(1)
    expect(account(driver).state).toBe('signedOut')
  })

  test('a sign-in by code shows its page and code; signing out forgets the devices', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/auth/status', { state: 'signedOut' })
    driver.intent({ type: 'account.signin', how: 'code' })
    expect(driver.last('_ai.localix/auth/begin')?.params).toEqual({ how: 'code' })
    driver.answer('_ai.localix/auth/begin', {
      attemptId: X1,
      url: 'https://id.localix.ai/device',
      userCode: 'WDJB-MJHT',
      expiresAt: '2026-12-10T12:00:00Z',
    })
    expect(account(driver).attempt).toEqual({
      id: X1,
      url: 'https://id.localix.ai/device',
      userCode: 'WDJB-MJHT',
    })
    note(driver, '_ai.localix/auth/changed', { state: 'signedIn', account: ANA })
    // Signed in anew: the devices are read again.
    expect(driver.count('_ai.localix/trust/state')).toBe(2)
    driver.answer('_ai.localix/trust/state', TRUST)
    expect(account(driver).devices.length).toBe(2)
    driver.intent({ type: 'account.signout' })
    expect(driver.count('_ai.localix/auth/signOut')).toBe(1)
    note(driver, '_ai.localix/auth/changed', { state: 'signedOut' })
    const out = account(driver)
    expect(out.state).toBe('signedOut')
    expect(out.devices).toEqual([])
    expect(out.attempt).toBeNull()
  })

  test('a sign-in turned down says why; one that ran out of time ends quietly', () => {
    const driver = new Driver().ready()
    note(driver, '_ai.localix/auth/changed', {
      state: 'signedOut',
      ended: { attemptId: X1, why: 'denied' },
    })
    expect(account(driver).problem).toContain('turned down')
    note(driver, '_ai.localix/auth/changed', {
      state: 'signedOut',
      ended: { attemptId: X2, why: 'expired' },
    })
    expect(account(driver).problem).toBeNull()
  })
})

describe('signing out', () => {
  test('Sign Out shows signed out at once; refused, localixd is read again and says why', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/auth/status', { state: 'signedIn', account: ANA })
    driver.answer('_ai.localix/trust/state', TRUST)
    driver.intent({ type: 'account.signout' })
    // At once, before localixd's word: the press is seen, the account's devices gone.
    expect(account(driver).state).toBe('signedOut')
    expect(account(driver).devices).toEqual([])
    const reads = driver.count('_ai.localix/auth/status')
    const effects = driver.fail('_ai.localix/auth/signOut', -32603, 'the keeper is busy')
    // Refused: said, and the sign-in read again as localixd holds it.
    expect(effects.some((effect) => effect.kind === 'notify')).toBe(true)
    expect(driver.count('_ai.localix/auth/status')).toBe(reads + 1)
    driver.answer('_ai.localix/auth/status', { state: 'signedIn', account: ANA })
    expect(account(driver).state).toBe('signedIn')
  })
})

describe('a role given with the approval', () => {
  test('the role goes with the approval as the new device’s grant on this machine', () => {
    const driver = signedIn()
    driver.intent({
      type: 'device.approve',
      rid: REQUEST.rid,
      code: '482913',
      role: 'work',
      shell: null,
    })
    expect(driver.last('_ai.localix/trust/approve')?.params).toEqual({
      rid: REQUEST.rid,
      code: '482913',
      grant: { profile: 'work' },
    })
  })

  test('an approval’s answer is not read as the log: the account’s devices stay', () => {
    const driver = signedIn()
    const before = account(driver).devices
    expect(before.length).toBeGreaterThan(0)
    driver.intent({
      type: 'device.approve',
      rid: REQUEST.rid,
      code: '482913',
      role: 'work',
      shell: null,
    })
    driver.answer('_ai.localix/trust/approve', { device: REQUEST.device })
    expect(account(driver).devices).toEqual(before)
    expect(account(driver).standing).toBe('member')
  })

  test('a terminal rule given with the approval is set on the device its answer names', () => {
    const driver = signedIn()
    const approve = { type: 'device.approve', rid: REQUEST.rid, code: '482913' } as const
    driver.intent({ ...approve, role: 'owner', shell: 'allow' })
    expect(driver.count('_ai.localix/devices/set')).toBe(0)
    driver.answer('_ai.localix/trust/approve', { device: REQUEST.device })
    const set = driver.last('_ai.localix/devices/set')?.params
    expect(set).toEqual({ device: REQUEST.device, shell: 'allow' })
  })

  test('no terminal rule is set when the role was not kept or none was given', () => {
    const driver = signedIn()
    const approve = { type: 'device.approve', rid: REQUEST.rid, code: '482913' } as const
    driver.intent({ ...approve, role: 'owner', shell: 'deny' })
    driver.answer('_ai.localix/trust/approve', { device: REQUEST.device, grantError: 'no' })
    driver.intent({ ...approve, role: 'owner', shell: null })
    driver.answer('_ai.localix/trust/approve', { device: REQUEST.device })
    expect(driver.count('_ai.localix/devices/set')).toBe(0)
  })

  test('a device let in whose role was not kept is said, not passed over', () => {
    const driver = signedIn()
    driver.intent({
      type: 'device.approve',
      rid: REQUEST.rid,
      code: '482913',
      role: 'work',
      shell: null,
    })
    const effects = driver.answer('_ai.localix/trust/approve', {
      device: REQUEST.device,
      grantError: 'access.toml could not be written',
    })
    expect(effects.some((one) => 'text' in one && one.text.includes('its role was not kept'))).toBe(
      true,
    )
  })
})

describe("the account's devices", () => {
  test('a new device asks, is read again for its code, and is approved with the digits', () => {
    const driver = signedIn()
    note(driver, '_ai.localix/trust/request', { ...REQUEST, side: 'approve' })
    expect(driver.count('_ai.localix/trust/requests')).toBe(2)
    driver.answer('_ai.localix/trust/requests', { requests: [{ ...REQUEST, ready: true }] })
    expect(account(driver).requests).toEqual([
      { rid: REQUEST.rid, name: 'iPhone', platform: 'ios', ready: true },
    ])
    driver.intent({
      type: 'device.approve',
      rid: REQUEST.rid,
      code: '482913',
      role: null,
      shell: null,
    })
    expect(driver.last('_ai.localix/trust/approve')?.params).toEqual({
      rid: REQUEST.rid,
      code: '482913',
    })
    const three = {
      ...TRUST,
      devices: [
        ...TRUST.devices,
        { device: REQUEST.device, name: 'iPhone', platform: 'ios', added: 3, this: false },
      ],
    }
    driver.answer('_ai.localix/trust/approve', three)
    const now = account(driver)
    expect(now.requests).toEqual([])
    expect(now.devices.map((device) => device.name)).toEqual(['Mac', 'box', 'iPhone'])
  })

  test('a wrong code is said, and the request it ended is gone', () => {
    const driver = signedIn()
    driver.answer('_ai.localix/trust/requests', { requests: [] })
    note(driver, '_ai.localix/trust/request', { ...REQUEST, side: 'approve' })
    driver.answer('_ai.localix/trust/requests', { requests: [{ ...REQUEST, ready: true }] })
    driver.intent({
      type: 'device.approve',
      rid: REQUEST.rid,
      code: '000000',
      role: null,
      shell: null,
    })
    const effects = driver.fail('_ai.localix/trust/approve', -32602, 'The code does not match')
    expect(
      effects.some((effect) => 'text' in effect && effect.text.includes('does not match')),
    ).toBe(true)
    expect(account(driver).requests).toEqual([])
  })

  test('a request denied is gone at once; one answered elsewhere is gone as told', () => {
    const driver = signedIn()
    note(driver, '_ai.localix/trust/request', { ...REQUEST, side: 'approve' })
    driver.answer('_ai.localix/trust/requests', { requests: [{ ...REQUEST, ready: false }] })
    driver.intent({ type: 'device.deny', rid: REQUEST.rid })
    expect(driver.last('_ai.localix/trust/deny')?.params).toEqual({ rid: REQUEST.rid })
    expect(account(driver).requests).toEqual([])
    note(driver, '_ai.localix/trust/request', { ...REQUEST, rid: 's'.repeat(22), side: 'approve' })
    driver.answer('_ai.localix/trust/requests', {
      requests: [{ ...REQUEST, rid: 's'.repeat(22), ready: true }],
    })
    note(driver, '_ai.localix/trust/request', {
      ...REQUEST,
      rid: 's'.repeat(22),
      side: 'approve',
      ended: 'accepted',
    })
    expect(account(driver).requests).toEqual([])
  })
})

describe('this machine and the log', () => {
  test('this machine waiting to join shows its code until it is let in', () => {
    const driver = signedIn()
    note(driver, '_ai.localix/trust/request', { ...REQUEST, side: 'join', code: '482 913' })
    expect(account(driver).joining).toEqual({ code: '482 913' })
    note(driver, '_ai.localix/trust/request', { ...REQUEST, side: 'join', ended: 'added' })
    expect(account(driver).joining).toBeNull()
  })

  test('a device removed or renamed shows as localixd answers', () => {
    const driver = signedIn()
    driver.intent({ type: 'device.rename', device: 'b'.repeat(32), name: 'build' })
    expect(driver.last('_ai.localix/trust/rename')?.params).toEqual({
      device: 'b'.repeat(32),
      name: 'build',
    })
    driver.intent({ type: 'device.remove', device: 'b'.repeat(32) })
    expect(driver.last('_ai.localix/trust/remove')?.params).toEqual({ device: 'b'.repeat(32) })
    driver.answer('_ai.localix/trust/remove', { ...TRUST, devices: [TRUST.devices[0]] })
    expect(account(driver).devices.map((device) => device.name)).toEqual(['Mac'])
  })

  test('the log changing elsewhere is shown as told', () => {
    const driver = signedIn()
    note(driver, '_ai.localix/trust/changed', { ...TRUST, standing: 'split', problem: 'Split' })
    expect(account(driver).standing).toBe('split')
    expect(account(driver).problem).toBe('Split')
  })
})

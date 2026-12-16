/**
 * The machine on the machines screen: its system asked once it is ready and shown as it
 * answers; its devices read when the screen asks, and read again after one is revoked, given a
 * role or a terminal's rule, or changed by another device while the screen shows them.
 */
import { describe, expect, test } from 'bun:test'

import type { DevicesView, SystemView } from '@localix-code/contracts'

import { Driver, plain } from './support/driver.ts'

const system = (driver: Driver) => plain(driver.replayed().system) as SystemView | null
const devices = (driver: Driver) => plain(driver.replayed().devices) as DevicesView

const INFO = {
  os: 'linux',
  osName: 'Ubuntu 24.04.1 LTS',
  kernel: '6.8.0',
  arch: 'x64',
  name: 'Build box',
  hostname: 'build-box',
  cpus: 4,
  memory: 17_179_869_184,
  daemon: { version: '0.8.0', startedAt: '2026-12-13T09:00:00Z', uptimeSeconds: 60 },
}

const LIST = {
  devices: [
    { id: 'local', name: 'This machine', profile: 'owner', shell: 'allow', manages: true },
    {
      id: 'web-3fa2c9d1',
      name: 'Phone',
      profile: 'chat',
      shell: 'ask',
      here: true,
      fingerprint: '4CYE-TXT4-4F3T-FY8J',
      created: '2026-12-01T09:14:03Z',
      lastSeen: '2026-12-13T11:59:40Z',
    },
  ],
  profiles: ['owner', 'full', 'chat'],
}

describe('the machine on the machines screen', () => {
  test('the device this connection is, as the machine named it, is kept', () => {
    const driver = new Driver().ready()
    expect(driver.replayed().connection.device).toBe('local')
  })

  test('its system is asked once it is ready and shown as it answers', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/machine/info')).toBe(1)
    driver.answer('_ai.localix/machine/info', INFO)
    expect(system(driver)).toEqual({
      name: 'Build box',
      hostname: 'build-box',
      os: 'linux',
      osName: 'Ubuntu 24.04.1 LTS',
      arch: 'x64',
      cpus: 4,
      memory: 17_179_869_184,
      home: null,
    })
  })

  test('the home folder is kept where the machine says it, to a device that may read it', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/machine/info', { ...INFO, home: '/home/builder' })
    expect(system(driver)?.home).toBe('/home/builder')
  })

  test('its devices are not read until a screen asks, then shown as listed', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/devices/list')).toBe(0)
    expect(devices(driver).read).toBe(false)
    driver.intent({ type: 'devices.read' })
    driver.answer('_ai.localix/devices/list', LIST)
    expect(devices(driver)).toEqual({
      read: true,
      asks: [],
      devices: [
        {
          id: 'local',
          name: 'This machine',
          profile: 'owner',
          shell: 'allow',
          here: false,
          manages: true,
          fingerprint: null,
          created: null,
          lastSeen: null,
        },
        {
          id: 'web-3fa2c9d1',
          name: 'Phone',
          profile: 'chat',
          shell: 'ask',
          here: true,
          manages: false,
          fingerprint: '4CYE-TXT4-4F3T-FY8J',
          created: '2026-12-01T09:14:03Z',
          lastSeen: '2026-12-13T11:59:40Z',
        },
      ],
    })
  })

  test('a device revoked is read again; a refused revoke is said', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'devices.revoke', device: 'web-3fa2c9d1' })
    expect(driver.last('_ai.localix/devices/revoke')?.params).toEqual({ device: 'web-3fa2c9d1' })
    driver.answer('_ai.localix/devices/revoke', {})
    expect(driver.count('_ai.localix/devices/list')).toBe(1)
    driver.intent({ type: 'devices.revoke', device: 'local' })
    const effects = driver.fail('_ai.localix/devices/revoke', -32600, 'local cannot be revoked')
    expect(effects.some((one) => 'text' in one && one.text.includes('revoked'))).toBe(true)
  })
})

describe('the machine’s devices and their roles', () => {
  test('a device of the account the machine gave no role is listed with none', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'devices.read' })
    driver.answer('_ai.localix/devices/list', {
      devices: [{ id: 'a'.repeat(32), name: 'Pixel 9', profile: null, shell: 'ask' }],
      profiles: [],
    })
    expect(devices(driver).devices[0]).toMatchObject({ profile: null, shell: 'ask' })
  })

  test('a shell rule the client does not know reads as the least: deny', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'devices.read' })
    driver.answer('_ai.localix/devices/list', {
      devices: [{ id: 'x', name: 'X', profile: 'work', shell: 'sometimes' }],
      profiles: [],
    })
    expect(devices(driver).devices[0]?.shell).toBe('deny')
  })

  test('a role given is the profile set on the machine, and the list is read again', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'devices.role', device: 'web-3fa2c9d1', role: 'work', self: false })
    expect(driver.last('_ai.localix/devices/set')?.params).toEqual({
      device: 'web-3fa2c9d1',
      profile: 'work',
    })
    driver.answer('_ai.localix/devices/set', {})
    expect(driver.count('_ai.localix/devices/list')).toBe(1)
  })

  test('this device lowering itself says it knows; a refusal is said', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'devices.role', device: 'web-3fa2c9d1', role: 'viewer', self: true })
    expect(driver.last('_ai.localix/devices/set')?.params).toEqual({
      device: 'web-3fa2c9d1',
      profile: 'viewer',
      self: true,
    })
    const effects = driver.fail('_ai.localix/devices/set', -32600, 'the last device that manages')
    expect(effects.some((one) => 'text' in one && one.text.includes('could not be changed'))).toBe(
      true,
    )
  })

  test('a terminal’s rule is set on the machine in its own words', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'devices.shell', device: 'web-3fa2c9d1', rule: 'allow' })
    expect(driver.last('_ai.localix/devices/set')?.params).toEqual({
      device: 'web-3fa2c9d1',
      shell: 'allow',
    })
  })

  test('devices changed by another are read again only while a screen shows them', () => {
    const driver = new Driver().ready()
    driver.line({ jsonrpc: '2.0', method: '_ai.localix/devices/changed', params: {} })
    expect(driver.count('_ai.localix/devices/list')).toBe(0)
    driver.intent({ type: 'devices.read' })
    driver.answer('_ai.localix/devices/list', LIST)
    driver.line({ jsonrpc: '2.0', method: '_ai.localix/devices/changed', params: {} })
    expect(driver.count('_ai.localix/devices/list')).toBe(2)
  })
})

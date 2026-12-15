/**
 * The machine on the machines screen: its system asked once it is ready and shown as it
 * answers; its devices read when the screen asks, and read again after one is revoked.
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
    { id: 'local', name: 'This machine', profile: 'owner' },
    {
      id: 'web-3fa2c9d1',
      name: 'Phone',
      profile: 'chat',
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
          fingerprint: null,
          created: null,
          lastSeen: null,
        },
        {
          id: 'web-3fa2c9d1',
          name: 'Phone',
          profile: 'chat',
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

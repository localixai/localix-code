/**
 * The phone app's one list of machines: its servers and the account's machines,
 * each under a key that says its kind, read back to the kind and its own id.
 */
import { describe, expect, test } from 'bun:test'

import { relayEntry } from '../src/host/machine-list.ts'
import { keyOf, listMachines, machineKey } from '../src/host/phone/machines.ts'

const sources = {
  phone: [{ id: 'ca0a0c', name: 'This phone', status: 'Running' }],
  account: [
    relayEntry(
      {
        device: 'a'.repeat(32),
        name: 'Studio',
        hostname: 'studio.local',
        platform: 'macos',
        version: '0.11.0',
        admission: 'account',
        remote: true,
        online: true,
        seen: 1,
        noise: 'n'.repeat(43),
        since: 1,
      },
      { joining: null, tooOld: false },
    ),
  ],
}

describe('one list', () => {
  test('this phone first, then the account, each with its kind', () => {
    const listed = listMachines(sources)
    expect(listed.map((each) => [each.id, each.kind, each.name, each.detail, each.root])).toEqual([
      ['phone:ca0a0c', 'phone', 'This phone', 'Running', '/root'],
      [`account:${'a'.repeat(32)}`, 'account', 'Studio', 'studio.local', ''],
    ])
  })

  test('nothing listed holds a token or a port', () => {
    const listed = JSON.stringify(listMachines(sources))
    expect(listed).not.toContain('"token"')
    expect(listed).not.toContain('Port')
  })
})

describe('a key', () => {
  test('reads back to its kind and own id', () => {
    expect(keyOf(machineKey('account', 'o1'))).toEqual({ kind: 'account', own: 'o1' })
    expect(keyOf('phone:a:b')).toEqual({ kind: 'phone', own: 'a:b' })
  })

  test('of no kind, or with no id, is none', () => {
    for (const key of ['ca0a0c', 'mac:1', 'other:1', 'phone:', ':x', ''])
      expect(keyOf(key)).toBeNull()
  })
})

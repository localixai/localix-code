/**
 * One machine list on every host (TERM-122): an account's machine is one entry however the host
 * learned of it (the relay's list, this Mac's localixd), its version and when it was seen only
 * where they are known; the account's machines each reached through the relay; the one whose key
 * answers on this computer's own port is This Computer, first, by its own id, with no code; and
 * none named so where none answers there.
 */
import { expect, test } from 'bun:test'

import type { AccountMachine } from '../src/host/account-machines.ts'
import { accountList, entryOf } from '../src/host/machine-list.ts'

const machine = (device: string, name: string): AccountMachine => ({
  device: device.repeat(32),
  name,
  hostname: `${name}.local`,
  version: '0.9.0',
  since: 1_700_000_000,
})
const DESK = machine('a', 'desk')
const BOX = machine('b', 'box')

test("the account's machines, each reached through the relay", () => {
  const list = accountList([DESK, BOX], null, 'This Computer')
  expect(list.map((each) => [each.id, each.name, each.way])).toEqual([
    [DESK.device, 'desk', 'relay'],
    [BOX.device, 'box', 'relay'],
  ])
  expect(list[0]).toMatchObject({ detail: 'desk.local', version: '0.9.0', seen: 1_700_000_000_000 })
})

test('the machine on this computer is This Computer, first, by its own id', () => {
  const list = accountList([DESK, BOX], BOX.device, 'This Computer')
  expect(list.map((each) => [each.id, each.name, each.way])).toEqual([
    [BOX.device, 'This Computer', 'this'],
    [DESK.device, 'desk', 'relay'],
  ])
  // Still the account's machine: its own name stays in sight beside the place.
  expect(list[0]?.detail).toBe('box')
})

test('an entry says its version and when it was seen only where they are known', () => {
  const known = { device: DESK.device, name: 'desk', version: '0.9.0', seen: 5 }
  expect(entryOf(known, 'there')).toEqual({
    id: DESK.device,
    name: 'desk',
    detail: 'there',
    root: '',
    way: 'relay',
    version: '0.9.0',
    seen: 5,
  })
  const unknown = entryOf({ ...known, version: '', seen: Number.NaN }, 'there')
  expect(unknown).not.toHaveProperty('version')
  expect(unknown).not.toHaveProperty('seen')
})

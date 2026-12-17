/**
 * One machine list on every host (TERM-122, TERM-150): an account's computer is one entry however
 * the host learned of it, with its state from its row (ready, remote access off, offline since a
 * moment, waiting on this device's request to the log); the one whose key answers on this
 * computer's own port is This Computer, first, by its own id, with no code. The list is read again
 * on the page's events, and a connection to a computer that is away waits until a read finds it
 * on, never on a timer.
 */
import { expect, test } from 'bun:test'
import type { Computer } from '@localix-code/contracts'

import { computerList } from '../src/host/computer-list.ts'
import { accountList, entryOf } from '../src/host/machine-list.ts'

const computer = (device: string, name: string, more: Partial<Computer> = {}): Computer => ({
  device: device.repeat(32),
  name,
  hostname: `${name}.local`,
  platform: 'macos',
  version: '0.11.0',
  admission: 'account',
  remote: true,
  online: true,
  seen: 1_700_000_000,
  noise: 'k'.repeat(43),
  since: 1_700_000_000,
  ...more,
})
const DESK = computer('a', 'desk')
const BOX = computer('b', 'box')
const AWAY = computer('c', 'away', { online: false, noise: null, since: null })
const OFF = computer('d', 'off', { online: false, remote: false, noise: null, since: null })

const quiet = () => ({ joining: null, tooOld: false }) as const

test("the account's computers, each reached through the relay, each with its state", () => {
  const list = accountList([DESK, AWAY, OFF], null, 'This Computer', quiet)
  expect(list.map((each) => [each.name, each.way, each.state?.kind])).toEqual([
    ['desk', 'relay', 'ready'],
    ['away', 'relay', 'offline'],
    ['off', 'relay', 'remote_off'],
  ])
  expect(list[0]).toMatchObject({ detail: 'desk.local', version: '0.11.0', admission: 'account' })
  expect(list[1]).toMatchObject({ seen: 1_700_000_000_000 })
})

test('the machine on this computer is This Computer, first, by its own id, reached by its port', () => {
  const list = accountList([DESK, BOX], BOX.device, 'This Computer', quiet)
  expect(list.map((each) => [each.id, each.name, each.way])).toEqual([
    [BOX.device, 'This Computer', 'local'],
    [DESK.device, 'desk', 'relay'],
  ])
  // Still the account's machine: its own name stays in sight beside the place.
  expect(list[0]?.detail).toBe('box')
})

test('a computer that admits by the log says where this device’s request stands', () => {
  const log = computer('e', 'old', { admission: 'log' })
  const asking = accountList([log], null, 'This Computer', () => ({
    joining: 'asking',
    tooOld: false,
  }))
  expect(asking[0]?.state).toEqual({ kind: 'joining' })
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

test('a read on an event tells every listener, and a computer away is waited for until a read finds it on', async () => {
  let rows: readonly Computer[] = [DESK, AWAY]
  const list = computerList({
    first: rows,
    ask: () => Promise.resolve({ computers: rows, revision: null }),
    shown: () => false,
    entries: (found) => accountList(found, null, 'This Computer', quiet),
  })
  let told = 0
  list.subscribe(() => (told += 1))
  expect((await list.online(DESK.device)).device).toBe(DESK.device)
  let reached: Computer | null = null
  void list.online(AWAY.device).then((found) => (reached = found))
  await list.refresh()
  expect(reached).toBeNull()
  rows = [DESK, { ...AWAY, online: true, noise: 'n'.repeat(43), since: 1 }]
  await list.refresh()
  expect(reached).toMatchObject({ device: AWAY.device, online: true })
  expect(told).toBe(2)
  expect(list.now()[1]?.state).toEqual({ kind: 'ready' })
})

test('a read that fails keeps the list, and a change of the facts tells the listeners', async () => {
  let facts: 'asking' | null = null
  const log = computer('e', 'old', { admission: 'log' })
  const list = computerList({
    first: [log],
    ask: () => Promise.reject(new Error('away')),
    shown: () => true,
    entries: (found) =>
      accountList(found, null, 'This Computer', () => ({ joining: facts, tooOld: false })),
  })
  let told = 0
  list.subscribe(() => (told += 1))
  await list.refresh()
  expect(list.now()).toHaveLength(1)
  facts = 'asking'
  list.changed()
  expect(told).toBe(1)
  expect(list.now()[0]?.state).toEqual({ kind: 'joining' })
})

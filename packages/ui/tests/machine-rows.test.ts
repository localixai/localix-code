/**
 * The account's machines as one list: the machine in use first, then the ones online, then the
 * offline ones of the account's log; browsers and phones are not machines; a query narrows it.
 */
import { expect, test } from 'bun:test'

import type { AccountDeviceView } from '@localix-code/contracts'

import type { MachineEntry } from '../src/machines/machine-list.ts'
import { isOwn, machineRows, matching, REACHED } from '../src/machines/machine-rows.ts'

const entry = (id: string, name: string): MachineEntry => ({ id, name, detail: '', way: 'relay' })
const device = (id: string, name: string, platform: string, here = false): AccountDeviceView => ({
  id,
  name,
  platform,
  here,
})

const list = [entry('b', 'Build box'), entry('m', "okak's MacBook Pro")]
const log = [
  device('m', "okak's MacBook Pro", 'macos', true),
  device('b', 'Build box', 'linux'),
  device('v', 'VPS', 'linux'),
  device('w', 'Chrome on a Mac', 'browser'),
  device('p', 'Pixel', 'android'),
]

test('the machine in use first, then online, then offline; no browser or phone', () => {
  const rows = machineRows(list, log, 'm', 0)
  expect(rows.map((row) => [row.name, row.status])).toEqual([
    ["okak's MacBook Pro", 'here'],
    ['Build box', 'online'],
    ['VPS', 'offline'],
  ])
  expect(rows[2]?.entry).toBeUndefined()
  expect(rows[0]?.word).toBe('In use')
  expect(rows[2]?.said).toBe('Not reachable now')
})

test('the machine in use is listed once even when the host names it its own way', () => {
  const rows = machineRows([entry('this', 'This Mac')], log, 'this', 0)
  expect(rows.map((row) => row.name)).toEqual(['This Mac', 'Build box', 'VPS'])
})

test('a query keeps the machines whose name holds every word, any case or accent', () => {
  const rows = machineRows(list, log, 'm', 0)
  expect(matching(rows, 'BOX').map((row) => row.name)).toEqual(['Build box'])
  expect(matching(rows, 'okak pro').map((row) => row.name)).toEqual(["okak's MacBook Pro"])
  expect(matching(rows, '  ')).toHaveLength(3)
})

test('a machine this device runs is told from one it reaches from afar, or cannot reach', () => {
  const ways = (['this', 'local', 'direct', 'relay'] as const).map((way): MachineEntry => ({
    id: way,
    name: way,
    detail: '',
    way,
  }))
  const rows = machineRows(ways, [device('v', 'VPS', 'linux')], 'this', 0)
  expect(rows.filter(isOwn).map((row) => row.id)).toEqual(['this', 'local'])
})

test('a machine its host runs itself says that it rests, and can still be chosen', () => {
  const mine = [
    { id: 'a', name: 'One', detail: '', way: 'this' as const },
    { id: 'b', name: 'Two', detail: '', way: 'this' as const, rest: 'Stopped' },
  ]
  const rows = machineRows(mine, [], 'a', 0)
  expect(rows.map((row) => [row.name, row.word, row.tone])).toEqual([
    ['One', 'In use', 'ok'],
    ['Two', 'Stopped', 'offline'],
  ])
  expect(REACHED[rows[1]?.status ?? 'offline']).toBe(true)
})

/**
 * The account's computers as the relay lists them (TERM-150): a row read strictly, and each
 * computer's one state as another device of the account sees it: ready, remote access off,
 * offline since a moment, an older version than the page speaks, and for a machine that admits by
 * the log where this device's request stands.
 */
import { expect, test } from 'bun:test'

import type { Computer } from '../src/computer.ts'
import { computerState, readComputers } from '../src/computer.ts'

const DEVICE = '34750f98bd59fcfc946da45aaabe933b'

const ROW = {
  device: DEVICE,
  name: 'Studio',
  hostname: 'studio.local',
  platform: 'macos',
  version: '0.11.0',
  admission: 'account',
  remote: true,
  online: true,
  seen: 1_796_895_000,
  noise: 'L-V9o0fNYkMVKNqsX7spBzD_9oSvxM_C7ZCZX1jLO3Q',
  since: 1_796_895_000,
}

const read = (rows: unknown): readonly Computer[] | null => readComputers(JSON.stringify(rows))

const only = (rows: unknown): Computer => {
  const [first] = read(rows) ?? []
  if (first === undefined) throw new Error('no computer read')
  return first
}

const quiet = { joining: null, tooOld: false } as const

test('a row of the relay is read whole, its key and its time while online', () => {
  expect(read([ROW])).toEqual([{ ...ROW, admission: 'account', platform: 'macos' }] as const)
})

test('a computer away has no key and no time it came, and an unknown platform is not said', () => {
  const away = only([
    { ...ROW, online: false, noise: undefined, since: undefined, platform: 'beos' },
  ])
  expect(away).toMatchObject({ online: false, noise: null, since: null, platform: null })
})

test('an answer that is not a list of rows, or a row that does not hold, is no list', () => {
  expect(readComputers('not json')).toBeNull()
  expect(read({ computers: [] })).toBeNull()
  expect(read([{ ...ROW, device: 'not-a-device' }])).toBeNull()
  expect(read([{ ...ROW, admission: 'maybe' }])).toBeNull()
  expect(read([{ ...ROW, remote: 'yes' }])).toBeNull()
  expect(read([])).toEqual([])
})

test('online with remote access on is ready', () => {
  expect(computerState(only([ROW]), quiet)).toEqual({ kind: 'ready' })
})

test('remote access turned off on the computer is said as such, never as offline', () => {
  const off = only([{ ...ROW, online: false, remote: false, noise: null, since: null }])
  expect(computerState(off, quiet)).toEqual({ kind: 'remote_off' })
})

test('a computer away with remote access on is offline since it was last seen', () => {
  const away = only([{ ...ROW, online: false, noise: null, since: null }])
  expect(computerState(away, quiet)).toEqual({ kind: 'offline', seen: ROW.seen * 1000 })
  const never = only([{ ...ROW, online: false, seen: 0 }])
  expect(computerState(never, quiet)).toEqual({ kind: 'offline', seen: null })
})

test('an online computer older than the page speaks needs an update', () => {
  expect(computerState(only([ROW]), { joining: null, tooOld: true })).toEqual({
    kind: 'needs_update',
  })
})

test('a request to the log holds only a machine that admits by the log', () => {
  const log = only([{ ...ROW, admission: 'log' }])
  expect(computerState(log, { joining: 'asking', tooOld: false })).toEqual({ kind: 'joining' })
  expect(computerState(log, { joining: 'refused', tooOld: false })).toEqual({
    kind: 'not_let_in',
  })
  const account = only([ROW])
  expect(computerState(account, { joining: 'refused', tooOld: false })).toEqual({ kind: 'ready' })
})

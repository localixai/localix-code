/**
 * Which screen the phone's app stands on: whatever a person left in the middle and whatever a server
 * does by itself, the app stands on a screen that is true, and one who has a computer sees no start.
 */
import type { PhoneServer } from '@localix-code/contracts'
import { harnessId, offeredAgents } from '@localix-code/contracts'
import { expect, test } from 'bun:test'

import { phoneList, stands } from '../src/host/phone/machines.ts'
import { askedFirst, screenOf } from '../src/host/phone/screen.ts'
import type { Start } from '../src/host/phone/start.ts'
import { keepStart, keptStart } from '../src/host/phone/start.ts'

const SERVER: PhoneServer = {
  id: 'a',
  name: 'This phone',
  phase: 'running',
  why: null,
  job: null,
  installed: true,
  versions: { ubuntu: null, node: null, localixd: null },
}
const BEGUN: PhoneServer = { ...SERVER, phase: 'failed', installed: false }
const COMPUTER = { id: 'd', name: 'Studio', detail: 'studio', root: '', way: 'relay' } as const
const START: Start = { server: 'a', agent: harnessId('claude-acp') }

/** The app opened on `servers`, a start kept or none. */
const opened = (servers: readonly PhoneServer[], computers = 0, kept: Start | null = null) =>
  screenOf(servers, computers, askedFirst(servers, kept))

test('with no computer at all, the start; with one of either kind, its window', () => {
  expect(opened([])).toEqual({ at: 'start', server: null, first: true })
  expect(opened([SERVER]).at).toBe('window')
  expect(opened([], 1).at).toBe('window')
})

test('a computer that joins while the start stands opens by itself', () => {
  const asked = askedFirst([], null)
  expect(screenOf([], 0, asked).at).toBe('start')
  expect(screenOf([], 1, asked).at).toBe('window')
})

test('a start goes on to its chat, wherever the app was closed in it', () => {
  expect(opened([BEGUN], 0, START)).toEqual({ at: 'start', server: BEGUN, first: true })
  // Its server runs, and its agent is not signed in yet: the start, never a window on nobody.
  expect(opened([SERVER], 2, START)).toEqual({ at: 'start', server: SERVER, first: false })
  expect(askedFirst([SERVER], START).start?.agent).toBe(START.agent)
  // One begun with nothing kept of it asks for the agent, its server going on.
  expect(askedFirst([BEGUN], null).start).toEqual({ server: 'a', agent: null })
})

test('a start whose server was removed leaves for the start, or for the computers there are', () => {
  const asked = { start: START, repairing: null }
  expect(screenOf([], 0, asked)).toEqual({ at: 'start', server: null, first: true })
  expect(screenOf([], 1, asked).at).toBe('window')
})

test('another server is asked for from the window, and a repair is watched', () => {
  const another = { start: { server: null, agent: null }, repairing: null }
  expect(screenOf([SERVER], 0, another)).toEqual({ at: 'start', server: null, first: false })
  expect(screenOf([SERVER], 0, { start: null, repairing: 'a' }).at).toBe('repair')
  expect(screenOf([SERVER], 0, { start: null, repairing: 'gone' }).at).toBe('window')
})

test('what is kept of a start is read back, and anything else is none', () => {
  const held = new Map<string, string>()
  const storage = {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  }
  expect(keptStart(storage)).toBeNull()
  keepStart(storage, START)
  expect(keptStart(storage)).toEqual(START)
  for (const key of held.keys()) held.set(key, '{"server":')
  expect(keptStart(storage)).toBeNull()
  keepStart(storage, null)
  expect(held.size).toBe(0)
})

test('the agents offered before there is a server: one it carries, each with its mark', () => {
  const offered = offeredAgents()
  expect(offered.length).toBeGreaterThan(3)
  expect(offered.filter((agent) => agent.added)).toHaveLength(1)
  expect(offered.every((agent) => agent.icon !== null && agent.description !== null)).toBe(true)
})

test('the list is the phone’s servers, then the account’s computers', () => {
  const stopped: PhoneServer = { ...SERVER, id: 'b', phase: 'stopped' }
  const list = phoneList([SERVER, stopped, { ...BEGUN, id: 'c' }], [COMPUTER])
  expect(list.map((each) => [each.id, each.rest ?? null])).toEqual([
    ['a', null],
    ['b', 'Stopped'],
    ['d', null],
  ])
  expect([stands(SERVER), stands({ ...SERVER, phase: 'starting' }), stands(stopped)]).toEqual([
    true,
    true,
    false,
  ])
})

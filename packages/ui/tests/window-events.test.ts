/**
 * The Event Center's list as a person reads it under the bell: a chat that asks, a program that
 * needs them or failed, a device that wants to join, localixd out of reach, an update failing or
 * at work; each in its section, what wants the person first, and each leading to what it is about.
 * And the status bar's work item: the shown project's chats and terminals at work or waiting.
 */
import { expect, test } from 'bun:test'

import { NO_ACCOUNT, sessionId, UNTOLD } from '@localix-code/contracts'
import type { SessionRow, TerminalEntry } from '@localix-code/contracts'

import type { AppUpdate, AppUpdateState } from '../src/home/app-updates.ts'
import { NOTHING_TOLD } from '../src/home/keeper.ts'
import { bellSign, eventsOf, LOOKS, workOf, workWords } from '../src/workspace/events.ts'

const id = (raw: string) => {
  const made = sessionId(raw)
  if (made === null) throw new Error(raw)
  return made
}

const chat = (raw: string, turn: SessionRow['turn'], cwd = '/w/shop'): SessionRow => ({
  id: id(raw),
  title: `Chat ${raw}`,
  cwd,
  harness: null,
  turn,
  updatedAt: 1,
  origin: 'made',
})

const terminal = (raw: string, state: TerminalEntry['state'], cwd = '/w/shop'): TerminalEntry => ({
  id: raw,
  cwd,
  folder: null,
  title: null,
  program: 'claude',
  state,
  end: null,
  cols: 80,
  rows: 24,
  told: UNTOLD,
})

const quiet = {
  sessions: [],
  terminals: [],
  account: NO_ACCOUNT,
  phase: 'ready',
  asks: [],
  keeper: null,
  update: null,
  outdated: null,
} as const

test('nothing waits: no event and no sign on the bell', () => {
  const events = eventsOf(quiet)
  expect(events).toEqual([])
  expect(bellSign(events)).toBeNull()
})

test('each thing is in its section, what wants the person first', () => {
  const events = eventsOf({
    ...quiet,
    sessions: [chat('a', 'running'), chat('b', 'waiting')],
    terminals: [terminal('t1', 'done'), terminal('t2', 'blocked'), terminal('t3', 'error')],
    account: {
      ...NO_ACCOUNT,
      requests: [{ rid: 'r'.repeat(22), name: 'Pixel', platform: 'android', ready: true }],
    },
    keeper: { ...NOTHING_TOLD, installing: '0.9.0' },
  })
  expect(events.map((event) => [LOOKS[event.kind].section, event.title])).toEqual([
    ['The Agent Asks You', 'Chat b'],
    ['Waiting for You', 'Pixel wants to join'],
    ['Programs Say', 'claude 2'],
    ['Programs Ended', 'claude 3'],
    ['Programs Finished', 'claude'],
    ['In Progress', 'Installing localixd 0.9.0…'],
  ])
  expect(events[0]?.lead).toEqual({ to: 'chat', id: id('b') })
  expect(events[2]?.lead).toEqual({ to: 'terminal', id: 't2' })
  expect(events[2]?.detail).toBe('Needs you · shop')
  expect(bellSign(events)).toBe('dot')
})

test('only work going on puts the ring on the bell; a failed update is quiet', () => {
  const working = eventsOf({ ...quiet, keeper: { ...NOTHING_TOLD, installing: '0.9.0' } })
  expect(bellSign(working)).toBe('ring')
  const failed = eventsOf({ ...quiet, keeper: { ...NOTHING_TOLD, failed: 'Update failed' } })
  expect(failed.map((event) => [LOOKS[event.kind].section, event.lead])).toEqual([
    ['Updates Failed', { to: 'settings' }],
  ])
  expect(bellSign(failed)).toBeNull()
})

test('localixd out of reach waits for the person; while it starts, nothing does', () => {
  expect(eventsOf({ ...quiet, phase: 'failed' }).map((event) => event.lead)).toEqual([
    { to: 'daemon' },
  ])
  expect(eventsOf({ ...quiet, phase: 'starting' })).toEqual([])
})

test('the work item counts the shown project alone, waiting first', () => {
  const sessions = [chat('a', 'running'), chat('b', 'running'), chat('c', 'waiting', '/w/other')]
  const terminals = [terminal('t1', 'working'), terminal('t2', 'blocked', '/w/other')]
  const item = workOf(sessions, terminals, '/w/shop')
  expect(item).toEqual({ waiting: 0, working: 3, first: { to: 'chat', id: id('a') } })
  if (item === null) return
  expect(workWords(item)).toEqual({
    words: '3 working',
    said: '3 sessions are at work: show the first',
  })
  const waits = workOf([...sessions, chat('d', 'waiting')], terminals, '/w/shop')
  expect(waits?.first).toEqual({ to: 'chat', id: id('d') })
  if (waits === null) return
  expect(workWords(waits).words).toBe('1 waiting')
  expect(workWords(waits).said).toBe('1 session waits for you: show the first')
})

test('nothing at work in the project: no work item', () => {
  expect(workOf([chat('a', 'idle')], [terminal('t1', 'done')], '/w/shop')).toBeNull()
  expect(workOf([chat('a', 'running', '/w/shopping')], null, '/w/shop')).toBeNull()
})

const ended = (raw: string, code: number) => ({
  ...terminal(raw, 'working'),
  end: { code, signal: null },
})

test('a program that ended: failed with a code, else finished, whatever it said before', () => {
  const events = eventsOf({ ...quiet, terminals: [ended('t1', 0), ended('t2', 2)] })
  expect(events.map((event) => [LOOKS[event.kind].section, event.detail])).toEqual([
    ['Programs Ended', 'Ended with code 2 · shop'],
    ['Programs Finished', 'Ended · shop'],
  ])
})

const told = (raw: string, said: Partial<TerminalEntry['told']>): TerminalEntry => ({
  ...terminal(raw, null),
  told: { ...UNTOLD, ...said },
})

test('a command that finished out of sight is news, with how it ended and how long it ran', () => {
  const events = eventsOf({
    ...quiet,
    terminals: [
      told('t1', { command: { n: 4, exit: 0, ranMs: 252_000 } }),
      told('t2', { command: { n: 5, exit: 2, ranMs: 45_000 } }),
      told('t3', { command: { n: 6, exit: null, ranMs: 3_720_000 } }),
    ],
  })
  expect(events.map((event) => [LOOKS[event.kind].section, event.detail])).toEqual([
    ['Commands Finished', 'Finished in 4m 12s · shop'],
    ['Commands Finished', 'Failed with 2 after 45s · shop'],
    ['Commands Finished', 'Ended after 1h 2m · shop'],
  ])
  expect(events[0]?.key).toBe('terminal:t1:command:4')
  expect(events[0]?.lead).toEqual({ to: 'terminal', id: 't1' })
  expect(LOOKS.command.urgent).toBe(true)
  expect(LOOKS.command.tone).toBe('info')
})

test('a bell rung unseen and a program’s note are what programs say; a failure goes first', () => {
  const events = eventsOf({
    ...quiet,
    terminals: [
      told('t1', { command: { n: 1, exit: 0, ranMs: 60_000 } }),
      told('t2', { bell: 2, note: { n: 3, words: 'cargo: Build done' } }),
      { ...terminal('t3', 'error') },
    ],
  })
  expect(events.map((event) => [LOOKS[event.kind].section, event.detail])).toEqual([
    ['Programs Say', 'cargo: Build done · shop'],
    ['Programs Say', 'Rang the bell · shop'],
    ['Programs Ended', 'Failed · shop'],
    ['Commands Finished', 'Finished in 1m 0s · shop'],
  ])
  expect(events.map((event) => event.key).slice(0, 2)).toEqual([
    'terminal:t2:note:3',
    'terminal:t2:bell:2',
  ])
})

const appUpdate = (app: AppUpdate, error: string | null = null): AppUpdateState => ({
  version: '0.1.0',
  app,
  auto: null,
  checking: false,
  checked: null,
  error,
  signed: true,
  finish: 'restart',
})

test('the app’s update ready waits under Updates, and its row restarts into it', () => {
  const events = eventsOf({ ...quiet, update: appUpdate({ state: 'ready', to: '0.2.0' }) })
  expect(events.map((event) => [LOOKS[event.kind].section, event.title, event.detail])).toEqual([
    ['Updates', 'Localix Code 0.2.0 is ready', 'You have 0.1.0. Restart to install it.'],
  ])
  expect(events[0]?.lead).toEqual({ to: 'restart' })
  expect(bellSign(events)).toBeNull()
})

test('the app’s update at work rings the bell; one that failed or was refused says why', () => {
  const fetching = eventsOf({
    ...quiet,
    update: appUpdate({ state: 'downloading', to: '0.2.0', done: 0.42 }),
  })
  expect(fetching.map((event) => [event.title, event.detail])).toEqual([
    ['Updating Localix Code to 0.2.0', '42%'],
  ])
  expect(bellSign(fetching)).toBe('ring')
  const failed = eventsOf({
    ...quiet,
    update: appUpdate({ state: 'failed', to: '0.2.0', why: 'app.zip does not match its checksum' }),
  })
  expect(failed.map((event) => [LOOKS[event.kind].section, event.title, event.detail])).toEqual([
    ['Updates Failed', 'Localix Code did not update', 'app.zip does not match its checksum'],
  ])
  const refused = eventsOf({
    ...quiet,
    update: appUpdate({ state: 'current' }, "the manifest's signature does not match it"),
  })
  expect(refused.map((event) => [event.title, event.detail, event.lead])).toEqual([
    [
      'Couldn’t check for updates',
      "the manifest's signature does not match it",
      { to: 'settings' },
    ],
  ])
  expect(eventsOf({ ...quiet, update: appUpdate({ state: 'current' }) })).toEqual([])
})

test("an older localixd kept for its work offers a restart, quietly, in localixd's panel", () => {
  const busy = eventsOf({ ...quiet, outdated: { serve: '0.8.0', acp: '0.9.0', idle: 'no' } })
  expect(busy).toEqual([
    {
      key: 'daemon:outdated:0.8.0:0.9.0:no',
      kind: 'update',
      title: 'localixd 0.9.0 is ready',
      detail: 'You have 0.8.0, which runs work now. Restart it when that is done.',
      lead: { to: 'daemon' },
    },
  ])
  expect(bellSign(busy)).toBeNull()
  const unknown = eventsOf({ ...quiet, outdated: { serve: null, acp: '0.9.0', idle: 'unknown' } })
  expect(unknown[0]?.detail).toBe('An older one runs. Restart it to use 0.9.0.')
})

test('a device asking for a terminal waits in the bell, its row showing the question again', () => {
  const events = eventsOf({
    ...quiet,
    asks: [{ id: 'k1', device: 'Chrome on a Mac', capability: 'terminals.shell', folder: null }],
  })
  expect(events).toEqual([
    {
      key: 'ask:k1',
      kind: 'waiting',
      title: 'Chrome on a Mac asks for a terminal',
      detail: 'Access',
      lead: { to: 'joins' },
    },
  ])
  expect(bellSign(events)).toBe('dot')
})

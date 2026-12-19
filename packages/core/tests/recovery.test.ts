/**
 * A connection to a machine through the relay, ended for each reason (TERM-118 E5.4): drops tried
 * again after a jittered wait that doubles to 30 s and never undercuts Retry-After, a connection
 * that held long enough starting over, a wait for the network or a fresh token instead of a timer,
 * the ends that are never tried again by themselves, and the list caught up from its cursor while
 * the view says it is recovering.
 */
import type { EndKind } from '@localix-code/contracts'
import { PeerError } from '@localix-ai/localixd-sdk'
import { describe, expect, test } from 'bun:test'

import type { Effect } from '../src/api.ts'
import { remoteWait } from '../src/recovery.ts'
import { Driver } from './support/driver.ts'
import { initResult } from './support/fixtures.ts'

const ended = (kind: EndKind, chance = 0.5, retryAfter: number | null = null) =>
  ({
    kind: 'exited',
    code: 1,
    signal: null,
    stderr: `closed ${kind}`,
    ended: { kind, retryAfter, chance },
  }) as const

const timerOf = (effects: readonly Effect[], now: number): number | null => {
  const timer = effects.find((effect) => effect.kind === 'timer')
  return timer && 'at' in timer && timer.at !== null ? timer.at - now : null
}
const spawns = (effects: readonly Effect[]) => effects.some((effect) => effect.kind === 'spawn')

/** The driver connected again after a drop, as the host does on `spawn`. */
function connectedAgain(driver: Driver): void {
  driver.event({ kind: 'spawned' })
  driver.answer('initialize', initResult())
}

describe('a remote connection that drops', () => {
  test('is made again after a wait drawn up to a bound that doubles to 30 s', () => {
    const driver = new Driver().ready()
    const waits: (number | null)[] = []
    for (let round = 0; round < 8; round += 1) {
      waits.push(timerOf(driver.event(ended('transient', 0.5)), driver.now))
      expect(spawns(driver.event({ kind: 'due' }))).toBe(true)
      driver.event({ kind: 'spawned' })
    }
    expect(waits).toEqual([250, 500, 1000, 2000, 4000, 8000, 15000, 15000])
    expect(driver.view.connection.phase).toBe('starting')
  })

  test('never sooner than the relay asked, and the draw is full jitter', () => {
    expect(remoteWait(0, { kind: 'transient', retryAfter: 5, chance: 0 })).toBe(5000)
    expect(remoteWait(3, { kind: 'transient', retryAfter: null, chance: 0 })).toBe(0)
    expect(remoteWait(40, { kind: 'offline', retryAfter: null, chance: 0.999 })).toBe(29_970)
  })

  test('starts over after it held 30 s, and keeps climbing after a short hold', () => {
    const driver = new Driver().ready()
    driver.event(ended('transient', 0.5))
    driver.event({ kind: 'due' })
    connectedAgain(driver)
    driver.now += 1000
    expect(timerOf(driver.event(ended('transient', 0.5)), driver.now)).toBe(500)
    driver.event({ kind: 'due' })
    connectedAgain(driver)
    driver.now += 30_000
    expect(timerOf(driver.event(ended('transient', 0.5)), driver.now)).toBe(250)
  })

  test('waits for the network instead of a timer while it is away', () => {
    const driver = new Driver().ready()
    driver.event({ kind: 'network', online: false })
    const effects = driver.event(ended('offline'))
    expect(timerOf(effects, driver.now)).toBeNull()
    expect(spawns(driver.event({ kind: 'due' }))).toBe(false)
    expect(spawns(driver.event({ kind: 'network', online: true }))).toBe(true)
  })

  test('waits for a fresh token after a refused one, staying passing until token arrives', () => {
    const driver = new Driver().ready()
    expect(timerOf(driver.event(ended('authentication')), driver.now)).toBeNull()
    expect(driver.view.connection).toMatchObject({
      phase: 'stopped',
      problem: {
        title: 'Refreshing connection…',
        actions: ['retry'],
        passing: true,
      },
    })
    expect(spawns(driver.event({ kind: 'network', online: true }))).toBe(false)
    expect(spawns(driver.event({ kind: 'token' }))).toBe(true)
    expect(driver.view.connection.phase).toBe('starting')
    connectedAgain(driver)
    expect(driver.view.connection.phase).toBe('ready')
  })
})

describe('a remote connection that is not tried again by itself', () => {
  for (const kind of ['trust', 'protocol', 'replaced', 'storage', 'closed'] as const) {
    test(kind, () => {
      const driver = new Driver().ready()
      const effects = driver.event(ended(kind))
      expect(timerOf(effects, driver.now)).toBeNull()
      expect(spawns(effects)).toBe(false)
      expect(spawns(driver.event({ kind: 'due' }))).toBe(false)
      expect(spawns(driver.event({ kind: 'token' }))).toBe(false)
      expect(spawns(driver.event({ kind: 'network', online: true }))).toBe(false)
    })
  }

  test('a removal offers nothing to press; a closed one is quiet', () => {
    const removed = new Driver().ready()
    removed.event(ended('trust'))
    expect(removed.view.connection).toMatchObject({ phase: 'failed', problem: { actions: [] } })
    const closed = new Driver().ready()
    closed.event(ended('closed'))
    expect(closed.view.connection).toMatchObject({ phase: 'stopped', problem: null })
  })

  test('the person can still retry what can be retried', () => {
    const driver = new Driver().ready()
    driver.event(ended('replaced'))
    expect(spawns(driver.intent({ type: 'daemon', action: 'retry' }))).toBe(true)
  })
})

test('back after a drop, the view is recovering until the list caught up from its cursor', () => {
  const driver = new Driver().ready()
  expect(driver.view.connection.recovering ?? false).toBe(false)
  driver.event(ended('transient'))
  driver.event({ kind: 'due' })
  connectedAgain(driver)
  expect(driver.view.connection).toMatchObject({ phase: 'ready', recovering: true })
  driver.answer('_ai.localix/sessions/since', { changes: [], cursor: 'Lm2pQ7xR4vNa:13' })
  expect(driver.view.connection.recovering).toBe(false)
})

test('a connection that closed before it answered is not shown as a daemon that cannot be read', () => {
  const driver = new Driver().ready()
  driver.event(ended('offline'))
  driver.event({ kind: 'due' })
  driver.event({ kind: 'spawned' })
  const closed = new PeerError('initialize', { kind: 'closed', reason: null })
  driver.event({ kind: 'refused', failure: { kind: 'peer', error: closed } })
  expect(driver.view.connection.phase).toBe('starting')
  expect(driver.view.connection.problem).toBeNull()
  driver.event(ended('offline'))
  expect(driver.view.connection.phase).toBe('stopped')
})

test('a catch-up that fails reads the list whole and ends the recovery', () => {
  const driver = new Driver().ready()
  driver.event(ended('transient'))
  driver.event({ kind: 'due' })
  connectedAgain(driver)
  expect(driver.view.connection.recovering).toBe(true)
  driver.fail('_ai.localix/sessions/since', -32603, 'Internal error')
  expect(driver.last('session/list')).toBeDefined()
  driver.answer('session/list', { sessions: [] })
  expect(driver.view.connection.recovering).toBe(false)
})

/** A live change of one session's title, at `cursor`. */
const titled = (title: string, cursor: string) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/sessions/changed',
  params: {
    op: 'updated',
    sessionId: 's-live',
    session: { sessionId: 's-live', cwd: '/w', title, updatedAt: '2026-12-12T12:00:00.000Z' },
    cursor,
  },
})

describe('a recovery that is interrupted or overtaken', () => {
  test('a second drop while catching up starts the catch-up again from the same cursor', () => {
    const driver = new Driver().ready()
    const cursor = driver.state.conn.listCursor
    driver.event(ended('transient', 0.5))
    driver.event({ kind: 'due' })
    connectedAgain(driver)
    expect(driver.last('_ai.localix/sessions/since')?.params).toEqual({ cursor })
    // Dropped again before the catch-up was answered: it is not counted as caught up.
    const second = timerOf(driver.event(ended('transient', 0.5)), driver.now)
    expect(driver.view.connection.recovering).toBe(false)
    expect(second).toBe(500)
    driver.event({ kind: 'due' })
    connectedAgain(driver)
    expect(driver.view.connection.recovering).toBe(true)
    expect(driver.last('_ai.localix/sessions/since')?.params).toEqual({ cursor })
    driver.answer('_ai.localix/sessions/since', { changes: [], cursor: 'Lm2pQ7xR4vNa:20' })
    expect(driver.view.connection.recovering).toBe(false)
    expect(driver.state.conn.listCursor).toBe('Lm2pQ7xR4vNa:20')
  })

  test('a live change that comes while catching up is kept, and the catch-up ends at its own cursor', () => {
    const driver = new Driver().ready()
    driver.event(ended('transient'))
    driver.event({ kind: 'due' })
    connectedAgain(driver)
    driver.line(titled('renamed live', 'Lm2pQ7xR4vNa:30'))
    expect(driver.view.sessions.find((row) => row.id === 's-live')?.title).toBe('renamed live')
    // The catch-up was made after that change, so it says the session as it is now.
    driver.answer('_ai.localix/sessions/since', {
      changes: [],
      cursor: 'Lm2pQ7xR4vNa:31',
    })
    expect(driver.view.sessions.find((row) => row.id === 's-live')?.title).toBe('renamed live')
    expect(driver.state.conn.listCursor).toBe('Lm2pQ7xR4vNa:31')
    expect(driver.view.connection.recovering).toBe(false)
  })
})

test('a change sent before a drop is not sent again by itself once connected again', () => {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.rename', id: 's1' as never, title: 'Fix the login' })
  const renames = () => driver.sent().filter((sent) => sent.method === '_ai.localix/session/rename')
  expect(renames()).toHaveLength(1)
  driver.event(ended('transient'))
  driver.event({ kind: 'due' })
  connectedAgain(driver)
  driver.answer('_ai.localix/sessions/since', { changes: [], cursor: 'Lm2pQ7xR4vNa:40' })
  // Whether it was done is the daemon's to say: the client neither repeats nor assumes it.
  expect(renames()).toHaveLength(1)
})

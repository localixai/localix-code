/**
 * A connection to a machine through the relay, ended for each reason (TERM-118 E5.4): drops tried
 * again after a jittered wait that doubles to 30 s and never undercuts Retry-After, a connection
 * that held long enough starting over, a wait for the network or a fresh token instead of a timer,
 * the ends that are never tried again by themselves, and the list read again whole while the view
 * says it is recovering.
 */
import type { EndKind } from '@localix-code/contracts'
import { PeerError } from '@localix-ai/localixd-sdk'
import { describe, expect, test } from 'bun:test'

import type { Effect } from '../src/api.ts'
import { drawn } from '../src/recovery.ts'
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
/** The network gone or back, the page before the person. */
const network = (online: boolean) =>
  ({ kind: 'presence', shown: true, online, away: 0, moved: false }) as const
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
      expect(spawns(driver.ring())).toBe(true)
      driver.event({ kind: 'spawned' })
    }
    expect(waits).toEqual([250, 500, 1000, 2000, 4000, 8000, 15000, 15000])
    expect(driver.view.connection.phase).toBe('starting')
  })

  test('never sooner than the relay asked, and the draw is full jitter', () => {
    const driver = new Driver().ready()
    expect(timerOf(driver.event(ended('busy', 0, 5)), driver.now)).toBe(5000)
    // Shown again, the pause is over but for what the relay asked.
    driver.event(network(false))
    expect(spawns(driver.event(network(true)))).toBe(false)
    expect(drawn(3, 0)).toBe(0)
    expect(drawn(40, 0.999)).toBe(29_970)
  })

  test('starts over after it held 30 s, and keeps climbing after a short hold', () => {
    const driver = new Driver().ready()
    driver.event(ended('transient', 0.5))
    driver.ring()
    connectedAgain(driver)
    driver.now += 1000
    expect(timerOf(driver.event(ended('transient', 0.5)), driver.now)).toBe(500)
    driver.ring()
    connectedAgain(driver)
    driver.now += 30_000
    expect(timerOf(driver.event(ended('transient', 0.5)), driver.now)).toBe(250)
  })

  test('waits for the network instead of a timer while it is away', () => {
    const driver = new Driver().ready()
    driver.event(network(false))
    const effects = driver.event(ended('offline'))
    expect(timerOf(effects, driver.now)).toBeNull()
    expect(spawns(driver.event({ kind: 'due' }))).toBe(false)
    expect(spawns(driver.event(network(true)))).toBe(true)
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
    expect(spawns(driver.event(network(true)))).toBe(false)
    expect(spawns(driver.event({ kind: 'token' }))).toBe(true)
    expect(driver.view.connection.phase).toBe('starting')
    connectedAgain(driver)
    expect(driver.view.connection.phase).toBe('ready')
  })
})

describe('a remote connection that is not tried again by itself', () => {
  for (const kind of ['trust', 'protocol', 'replaced', 'unkept', 'closed'] as const) {
    test(kind, () => {
      const driver = new Driver().ready()
      const effects = driver.event(ended(kind))
      expect(timerOf(effects, driver.now)).toBeNull()
      expect(spawns(effects)).toBe(false)
      expect(spawns(driver.event({ kind: 'due' }))).toBe(false)
      expect(spawns(driver.event({ kind: 'token' }))).toBe(false)
      expect(spawns(driver.event(network(true)))).toBe(false)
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

test('back after a drop, the view is recovering until the list is read again whole', () => {
  const driver = new Driver().ready()
  expect(driver.view.connection.recovering ?? false).toBe(false)
  driver.event(ended('transient'))
  driver.ring()
  connectedAgain(driver)
  expect(driver.view.connection).toMatchObject({ phase: 'ready', recovering: true })
  expect(driver.last('session/list')?.params).toEqual({})
  driver.answer('session/list', { sessions: [] })
  expect(driver.view.connection.recovering).toBe(false)
})

test('a connection that closed before it answered is not shown as a daemon that cannot be read', () => {
  const driver = new Driver().ready()
  driver.event(ended('offline'))
  driver.ring()
  driver.event({ kind: 'spawned' })
  const closed = new PeerError('initialize', { kind: 'closed', reason: null })
  driver.event({ kind: 'refused', failure: { kind: 'peer', error: closed } })
  expect(driver.view.connection.phase).toBe('starting')
  expect(driver.view.connection.problem).toBeNull()
  driver.event(ended('offline'))
  expect(driver.view.connection.phase).toBe('stopped')
})

test('a list that cannot be read ends the recovery with what is shown', () => {
  const driver = new Driver().ready()
  driver.event(ended('transient'))
  driver.ring()
  connectedAgain(driver)
  expect(driver.view.connection.recovering).toBe(true)
  driver.fail('session/list', -32603, 'Internal error')
  expect(driver.view.connection.recovering).toBe(false)
  expect(driver.state.conn.listStage).toBeNull()
})

/** A session as the list or a change says it, titled `title`. */
const entry = (id: string, title: string) => ({
  sessionId: id,
  cwd: '/w',
  title,
  updatedAt: '2026-12-12T12:00:00.000Z',
  _meta: { 'ai.localix/origin': 'made' },
})

/** A live change: `id` titled `title`, or deleted. */
const changed = (id: string, title: string | null) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/sessions/changed',
  params:
    title === null
      ? { op: 'deleted', sessionId: id }
      : { op: 'updated', sessionId: id, session: entry(id, title) },
})

describe('a list read again while it changes', () => {
  test('a second drop while reading reads it again from the start', () => {
    const driver = new Driver().ready()
    driver.event(ended('transient', 0.5))
    driver.ring()
    connectedAgain(driver)
    const lists = driver.count('session/list')
    // Dropped again before the list was answered: it is not counted as read.
    const second = timerOf(driver.event(ended('transient', 0.5)), driver.now)
    expect(driver.view.connection.recovering).toBe(false)
    expect(second).toBe(500)
    driver.ring()
    connectedAgain(driver)
    expect(driver.view.connection.recovering).toBe(true)
    expect(driver.count('session/list')).toBe(lists + 1)
    driver.answer('session/list', { sessions: [entry('a', 'one')] })
    expect(driver.view.sessions.map((row) => row.title)).toEqual(['one'])
    expect(driver.view.connection.recovering).toBe(false)
  })

  test('the list is shown once, at its last page, with the changes that came meanwhile on it', () => {
    const driver = new Driver().ready()
    driver.event(ended('transient'))
    driver.ring()
    connectedAgain(driver)
    driver.answer('session/list', {
      sessions: [entry('a', 'one'), entry('b', 'two')],
      nextCursor: 'p2',
    })
    // Not shown yet: the view keeps what it had until the whole list is read.
    expect(driver.view.sessions.some((row) => row.id === 'b')).toBe(false)
    driver.line(changed('a', 'renamed'))
    driver.line(changed('b', null))
    driver.answer('session/list', { sessions: [entry('c', 'three')] })
    expect(driver.view.sessions.map((row) => [row.id, row.title])).toEqual([
      ['a', 'renamed'],
      ['c', 'three'],
    ])
    expect(driver.state.conn.listStage).toBeNull()
  })

  test('a session gone from the daemon while away is gone from the list', () => {
    const driver = new Driver().ready()
    expect(driver.view.sessions).toHaveLength(1)
    driver.event(ended('transient'))
    driver.ring()
    connectedAgain(driver)
    driver.answer('session/list', { sessions: [entry('a', 'one')] })
    expect(driver.view.sessions.map((row) => String(row.id))).toEqual(['a'])
  })
})

// The one exception is a prompt, which its key keeps from acting twice (`outgoing.ts`).
test('a change sent before a drop is not sent again by itself once connected again', () => {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.rename', id: 's1' as never, title: 'Fix the login' })
  const renames = () => driver.sent().filter((sent) => sent.method === '_ai.localix/session/rename')
  expect(renames()).toHaveLength(1)
  driver.event(ended('transient'))
  driver.ring()
  connectedAgain(driver)
  driver.answer('session/list', { sessions: [] })
  // Whether it was done is the daemon's to say: the client neither repeats nor assumes it.
  expect(renames()).toHaveLength(1)
})

/**
 * A connection the page has a reason to doubt (the page back after a while, another network, a
 * machine that says nothing): it proves it is alive with one request localixd answers anyway, within one due moment.
 * A stream that went dead without a close (a phone's browser put to sleep) never answers, so it is
 * treated as closed and made again, the chats read anew, with no reload; one that answers is left
 * as it is (TERM-150, finding 21).
 */
import { describe, expect, test } from 'bun:test'

import type { Effect } from '../src/api.ts'
import { ALIVE_MIN_MS, ALIVE_MS, HANDSHAKE_ALIVE_MS, aliveWait } from '../src/alive.ts'
import { Driver } from './support/driver.ts'
import { CREATED, initResult } from './support/fixtures.ts'

const INFO = '_ai.localix/daemon/info'
/** The page back in front of the person after `away` ms, on the same network. */
const backAfter = (away = 60_000) =>
  ({ kind: 'presence', shown: true, online: true, away, moved: false }) as const
const has = (effects: readonly Effect[], kind: Effect['kind']) =>
  effects.some((effect) => effect.kind === kind)
/** The moment the last `timer` among `effects` names (null: none armed), or undefined with none. */
const timerAt = (effects: readonly object[]): number | null | undefined => {
  const timer = effects.find(
    (effect): effect is Extract<Effect, { kind: 'timer' }> =>
      'kind' in effect && effect.kind === 'timer',
  )
  return timer?.at
}

describe('a connection doubted', () => {
  test('that never answers is closed and made again, the chats read anew', () => {
    const driver = new Driver().ready()
    const asked = driver.count(INFO)
    const read = () => driver.count('session/list')
    const lists = read()
    const woke = driver.event(backAfter())
    expect(driver.count(INFO)).toBe(asked + 1)
    expect(timerAt(woke)).toBe(driver.now + ALIVE_MIN_MS)
    driver.now += ALIVE_MIN_MS
    const late = driver.event({ kind: 'due' })
    expect(has(late, 'kill')).toBe(true)
    expect(driver.view.connection.phase).toBe('starting')
    // The dead stream's end, as closing it says it: the new one is made at once.
    const ended = driver.event({ kind: 'exited', code: 0, signal: null, stderr: '' })
    expect(has(ended, 'spawn')).toBe(true)
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.view.connection.phase).toBe('ready')
    expect(read()).toBe(lists + 1)
  })

  test('whose moment is told a little early is waited for to its end, then made again', () => {
    // One browser's timer rings up to a millisecond before the clock reaches its moment.
    const driver = new Driver().ready()
    driver.event(backAfter())
    const moment = driver.now + ALIVE_MIN_MS
    driver.now = moment - 1
    const early = driver.event({ kind: 'due' })
    expect(has(early, 'kill')).toBe(false)
    expect(timerAt(early)).toBe(moment)
    driver.now = moment
    expect(has(driver.event({ kind: 'due' }), 'kill')).toBe(true)
  })

  test('that answers in time is left as it is', () => {
    const driver = new Driver().ready()
    driver.event(backAfter())
    const answered = driver.answer(INFO, { version: '0.11.0' })
    expect(timerAt(answered)).toBeNull()
    driver.now += ALIVE_MS
    const due = driver.event({ kind: 'due' })
    expect(has(due, 'kill')).toBe(false)
    expect(has(due, 'spawn')).toBe(false)
    expect(driver.view.connection.phase).toBe('ready')
  })

  test('a refusal is an answer too: the stream is alive', () => {
    const driver = new Driver().ready()
    driver.event(backAfter())
    driver.fail(INFO, -32003, 'not allowed')
    driver.now += ALIVE_MS
    expect(has(driver.event({ kind: 'due' }), 'kill')).toBe(false)
  })
})

describe('a connection doubted again', () => {
  test('is asked once however many reasons come, and nothing is asked while down', () => {
    const driver = new Driver().ready()
    driver.event(backAfter())
    const asked = driver.count(INFO)
    driver.event(backAfter())
    expect(driver.count(INFO)).toBe(asked)
    const down = new Driver()
    const before = down.count(INFO)
    expect(has(down.event(backAfter()), 'timer')).toBe(false)
    expect(down.count(INFO)).toBe(before)
  })

  test('waking while waiting in remote backoff reconnects immediately without waiting out the timer', () => {
    const driver = new Driver().ready()
    driver.event({
      kind: 'exited',
      code: null,
      signal: null,
      stderr: '',
      ended: { kind: 'transient', retryAfter: null, chance: 0.9 },
    })
    expect(driver.view.connection.phase).toBe('stopped')
    const woke = driver.event(backAfter())
    expect(has(woke, 'spawn')).toBe(true)
    expect(timerAt(woke)).toBeNull()
    expect(driver.view.connection.phase).toBe('starting')
  })

  test('is not asked after a short look away, but for another network', () => {
    const driver = new Driver().ready()
    const asked = driver.count(INFO)
    driver.now += 5_000
    driver.event(backAfter(5_000))
    expect(driver.count(INFO)).toBe(asked)
    driver.event({ ...backAfter(5_000), moved: true })
    expect(driver.count(INFO)).toBe(asked + 1)
  })

  test('is asked after a long one though the page has just read what the dead stream had brought', () => {
    const driver = new Driver().ready()
    const asked = driver.count(INFO)
    driver.now += 60_000
    driver.line(CREATED)
    driver.event(backAfter())
    expect(driver.count(INFO)).toBe(asked + 1)
    driver.line(CREATED)
    driver.now += ALIVE_MS
    expect(has(driver.event({ kind: 'due' }), 'kill')).toBe(true)
  })

  test('that is slow under much else to say is given longer, until nothing comes', () => {
    const driver = new Driver().ready()
    driver.event(backAfter())
    const late: boolean[] = []
    for (let step = 0; step < 20; step += 1) {
      driver.now += 500
      driver.line(CREATED)
      late.push(has(driver.event({ kind: 'due' }), 'kill'))
    }
    expect(late).not.toContain(true)
    driver.now += ALIVE_MIN_MS
    expect(has(driver.event({ kind: 'due' }), 'kill')).toBe(true)
  })

  test('under a long message on its way is given long, and closed once nothing moves', () => {
    const driver = new Driver().ready()
    driver.event({ kind: 'moved', came: false, busy: true })
    driver.event(backAfter())
    driver.event({ kind: 'prepared' })
    for (let step = 0; step < 6; step += 1) {
      driver.now += 5_000
      driver.event({ kind: 'moved', came: true, busy: true })
      expect(has(driver.event({ kind: 'due' }), 'kill')).toBe(false)
    }
    driver.now += 8_000
    expect(has(driver.event({ kind: 'due' }), 'kill')).toBe(true)
  })
})

describe('how long a doubt lasts', () => {
  test('waits no longer than the connection took to make, within its floor and ceiling', () => {
    // Waiting past what a new connection costs never pays: one made in 1.2 s is given 1.2 s.
    const made = new Driver()
    made.event({ kind: 'spawned' })
    made.now += 1_200
    made.answer('initialize', initResult())
    expect(timerAt(made.event(backAfter()))).toBe(made.now + 1_200)
    expect(aliveWait(null)).toBe(ALIVE_MS)
    expect(aliveWait(10)).toBe(ALIVE_MIN_MS)
    expect(aliveWait(9_000)).toBe(ALIVE_MS)
  })

  test('that ends while doubted is made again at once, with no wait drawn', () => {
    const driver = new Driver().ready()
    driver.event(backAfter())
    const ended = driver.event({
      kind: 'exited',
      code: null,
      signal: null,
      stderr: '',
      ended: { kind: 'transient', retryAfter: null, chance: 0.9 },
    })
    expect(has(ended, 'spawn')).toBe(true)
    expect(driver.view.connection.phase).toBe('starting')
  })

  test('that ends while doubted still keeps a wait the relay asked for', () => {
    const driver = new Driver().ready()
    driver.event(backAfter())
    const ended = driver.event({
      kind: 'exited',
      code: null,
      signal: null,
      stderr: '',
      ended: { kind: 'transient', retryAfter: 3, chance: 0.9 },
    })
    expect(has(ended, 'spawn')).toBe(false)
    expect(timerAt(ended)).toBe(driver.now + 3_000)
  })
})

describe('wake edge cases', () => {
  test('waking while stuck mid-handshake bounds the hung connect and replaces it', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    const woke = driver.event(backAfter())
    expect(timerAt(woke)).toBe(driver.now + HANDSHAKE_ALIVE_MS)
    driver.now += HANDSHAKE_ALIVE_MS
    const due = driver.event({ kind: 'due' })
    expect(has(due, 'kill')).toBe(true)
    const ended = driver.event({ kind: 'exited', code: 0, signal: null, stderr: '' })
    expect(has(ended, 'spawn')).toBe(true)
  })

  test('waking after a handshake has already stalled past the grace window bounds it to ALIVE_MS', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.now += HANDSHAKE_ALIVE_MS
    const woke = driver.event(backAfter())
    expect(timerAt(woke)).toBe(driver.now + ALIVE_MS)
  })

  test('waking never disrupts a terminal protocol mismatch screen', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.event({
      kind: 'refused',
      failure: { kind: 'protocol', sdk: 2, version: '0.1.0', daemon: 1 },
    })
    expect(driver.view.connection.phase).toBe('failed')
    const woke = driver.event(backAfter())
    expect(has(woke, 'timer')).toBe(false)
    expect(has(woke, 'kill')).toBe(false)
    expect(has(woke, 'spawn')).toBe(false)
    expect(driver.view.connection.phase).toBe('failed')
  })

  test('coming back recovers from exhausted local restart backoff', () => {
    const driver = new Driver()
    for (let i = 0; i < 6; i += 1) {
      driver.event({ kind: 'spawned' })
      driver.event({ kind: 'exited', code: 1, signal: null, stderr: 'boom' })
      if (i < 5) driver.event({ kind: 'due' })
    }
    expect(driver.view.connection.phase).toBe('failed')
    const woke = driver.event(backAfter())
    expect(has(woke, 'spawn')).toBe(true)
    expect(driver.view.connection.phase).toBe('starting')
  })
})

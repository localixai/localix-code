/**
 * A connection the page has a reason to doubt (the page shown again, the network back, the page
 * thawed): it proves it is alive with one request localixd answers anyway, within one due moment.
 * A stream that went dead without a close (a phone's browser put to sleep) never answers, so it is
 * treated as closed and made again, the chats read anew, with no reload; one that answers is left
 * as it is (TERM-150, finding 21).
 */
import { describe, expect, test } from 'bun:test'

import type { Effect } from '../src/api.ts'
import { ALIVE_MS, HANDSHAKE_ALIVE_MS } from '../src/alive.ts'
import { Driver } from './support/driver.ts'
import { initResult } from './support/fixtures.ts'

const INFO = '_ai.localix/daemon/info'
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
    const read = () => driver.count('session/list') + driver.count('_ai.localix/sessions/since')
    const lists = read()
    const woke = driver.event({ kind: 'wake' })
    expect(driver.count(INFO)).toBe(asked + 1)
    expect(timerAt(woke)).toBe(driver.now + ALIVE_MS)
    driver.now += ALIVE_MS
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

  test('that answers in time is left as it is', () => {
    const driver = new Driver().ready()
    driver.event({ kind: 'wake' })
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
    driver.event({ kind: 'wake' })
    driver.fail(INFO, -32003, 'not allowed')
    driver.now += ALIVE_MS
    expect(has(driver.event({ kind: 'due' }), 'kill')).toBe(false)
  })

  test('is asked once however many reasons come, and nothing is asked while down', () => {
    const driver = new Driver().ready()
    driver.event({ kind: 'wake' })
    const asked = driver.count(INFO)
    driver.event({ kind: 'wake' })
    expect(driver.count(INFO)).toBe(asked)
    const down = new Driver()
    const before = down.count(INFO)
    expect(has(down.event({ kind: 'wake' }), 'timer')).toBe(false)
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
    const woke = driver.event({ kind: 'wake' })
    expect(has(woke, 'spawn')).toBe(true)
    expect(timerAt(woke)).toBeNull()
    expect(driver.view.connection.phase).toBe('starting')
  })
})

describe('wake edge cases', () => {
  test('waking while stuck mid-handshake bounds the hung connect and replaces it', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    const woke = driver.event({ kind: 'wake' })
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
    const woke = driver.event({ kind: 'wake' })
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
    const woke = driver.event({ kind: 'wake' })
    expect(has(woke, 'timer')).toBe(false)
    expect(has(woke, 'kill')).toBe(false)
    expect(has(woke, 'spawn')).toBe(false)
    expect(driver.view.connection.phase).toBe('failed')
  })

  test('waking or regaining network recovers from exhausted local restart backoff', () => {
    const driver = new Driver()
    for (let i = 0; i < 6; i += 1) {
      driver.event({ kind: 'spawned' })
      driver.event({ kind: 'exited', code: 1, signal: null, stderr: 'boom' })
      if (i < 5) driver.event({ kind: 'due' })
    }
    expect(driver.view.connection.phase).toBe('failed')
    const woke = driver.event({ kind: 'wake' })
    expect(has(woke, 'spawn')).toBe(true)
    expect(driver.view.connection.phase).toBe('starting')
  })
})

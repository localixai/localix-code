/**
 * A chat's turn as a device that may only watch it sees it. A question goes only to a device that
 * may answer it, and the agent says only that its turn runs, so what says the turn waits is the
 * daemon's word on the session's row (`ai.localix/turn`). The open chat takes that word: opened
 * while the turn waits, its replay's `running` leaves it waiting, and the turn read again on the
 * row moves it; a row never ends or starts a turn the chat's own stream has not.
 */
import { describe, expect, test } from 'bun:test'

import { Driver, SID } from './support/driver.ts'
import { IDLE, PERMISSION, RUNNING, S } from './support/fixtures.ts'

/** The session's row as the daemon says it now, with its turn. */
function row(driver: Driver, turn: string, op = 'updated'): void {
  driver.line({
    jsonrpc: '2.0',
    method: '_ai.localix/sessions/changed',
    params: {
      op,
      sessionId: S,
      session: {
        sessionId: S,
        cwd: '/w',
        updatedAt: '2026-11-29T12:00:00.000Z',
        _meta: { 'ai.localix/turn': { state: turn }, 'ai.localix/origin': 'made' },
      },
      cursor: 'Lm2pQ7xR4vNa:13',
    },
  })
}

/** The chat opened from its row, its replay holding the turn's `running`. */
function watching(turn: string): Driver {
  const driver = new Driver().ready()
  row(driver, turn, 'created')
  driver.intent({ type: 'session.open', id: SID })
  driver.line(RUNNING)
  driver.line({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId: S, update: { sessionUpdate: 'replay_complete' } },
  })
  return driver
}

const state = (driver: Driver) => driver.view.open[SID]?.turn.state

describe('a watched turn', () => {
  test('opened while it waits on a question it is not sent, it reads waiting', () => {
    const driver = watching('waiting')
    expect(driver.view.open[SID]?.asks).toEqual([])
    expect(state(driver)).toBe('waiting')
  })

  test('a question asked or answered while it is watched moves it by the row', () => {
    const driver = watching('running')
    expect(state(driver)).toBe('running')
    row(driver, 'waiting')
    expect(state(driver)).toBe('waiting')
    row(driver, 'running')
    expect(state(driver)).toBe('running')
  })

  test('the row neither ends the turn nor starts one', () => {
    const driver = watching('running')
    row(driver, 'idle')
    expect(state(driver)).toBe('running')
    driver.line(IDLE())
    expect(state(driver)).toBe('idle')
    row(driver, 'waiting')
    expect(state(driver)).toBe('idle')
  })

  test('a question it is sent keeps it waiting whatever the row says', () => {
    const driver = watching('running')
    driver.line(PERMISSION)
    row(driver, 'running')
    expect(state(driver)).toBe('waiting')
  })
})

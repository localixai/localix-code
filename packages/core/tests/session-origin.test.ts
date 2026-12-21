/**
 * The list is the sessions localixd made for a client (LXD-051): an entry it says was found in a
 * harness's own list, or that says nothing of where it came from (an older daemon), is left out.
 * A row takes its order and its creation from `ai.localix/times`, and shows its last message's
 * time (`updatedAt`).
 */
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'
import { initResult, LIST_RESULT } from './support/fixtures.ts'

/** The list's entry, its `_meta` saying `origin` and `times` where given. */
const listed = (origin: unknown, times?: unknown) => ({
  ...LIST_RESULT,
  sessions: LIST_RESULT.sessions.map((entry) => ({
    ...entry,
    updatedAt: '2026-12-20T10:05:00.000Z',
    _meta: {
      'ai.localix/harness': { id: 'claude-acp', name: 'Claude Code' },
      'ai.localix/turn': { state: 'idle' },
      ...(origin === undefined ? {} : { 'ai.localix/origin': origin }),
      ...(times === undefined ? {} : { 'ai.localix/times': times }),
    },
  })),
})

const rowsOf = (origin: unknown, times?: unknown) => {
  const driver = new Driver()
  driver.event({ kind: 'spawned' })
  driver.answer('initialize', initResult())
  driver.answer('session/list', listed(origin, times))
  return driver.view.sessions
}

describe('the list is the sessions made through localixd', () => {
  test('a made session is listed; a found one, or one that says nothing, is not', () => {
    expect(rowsOf('made')).toHaveLength(1)
    expect(rowsOf('found')).toEqual([])
    expect(rowsOf(undefined)).toEqual([])
  })

  test('its order and creation come from ai.localix/times; its time is its last message', () => {
    const times = { createdAt: '2026-12-20T09:00:00.000Z', promptedAt: '2026-12-20T10:00:00.000Z' }
    const [row] = rowsOf('made', times)
    expect(row?.orderAt).toBe(Date.parse('2026-12-20T10:00:00.000Z'))
    expect(row?.createdAt).toBe(Date.parse('2026-12-20T09:00:00.000Z'))
    expect(row?.updatedAt).toBe(Date.parse('2026-12-20T10:05:00.000Z'))
  })

  test('with no times, the order is its last message and its creation unknown', () => {
    const [row] = rowsOf('made')
    expect(row?.orderAt).toBe(row?.updatedAt)
    expect(row?.createdAt).toBeNull()
  })
})

/**
 * Where a listed session came from (TERM-135): the row takes localixd's `ai.localix/origin` (made
 * through it, found in a harness's own list); an entry that says nothing, or a value this client
 * does not know yet, reads as unknown, as the daemon's docs ask of a client.
 */
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'
import { initResult, LIST_RESULT } from './support/fixtures.ts'

/** The list's entry, its `_meta` saying `origin` where one is given. */
const listed = (origin: unknown) => ({
  ...LIST_RESULT,
  sessions: LIST_RESULT.sessions.map((entry) => ({
    ...entry,
    _meta: {
      'ai.localix/harness': { id: 'claude-acp', name: 'Claude Code' },
      'ai.localix/turn': { state: 'idle' },
      ...(origin === undefined ? {} : { 'ai.localix/origin': origin }),
    },
  })),
})

const originOf = (origin: unknown) => {
  const driver = new Driver()
  driver.event({ kind: 'spawned' })
  driver.answer('initialize', initResult())
  driver.answer('session/list', listed(origin))
  return driver.view.sessions.map((row) => row.origin)
}

describe('a listed session says where it came from', () => {
  test("made through localixd, or found in a harness's own list", () => {
    expect(originOf('made')).toEqual(['made'])
    expect(originOf('found')).toEqual(['found'])
  })

  test('nothing said, or a value not known yet, reads as unknown', () => {
    expect(originOf(undefined)).toEqual(['unknown'])
    expect(originOf('copied')).toEqual(['unknown'])
  })
})

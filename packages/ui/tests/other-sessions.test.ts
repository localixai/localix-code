/**
 * Other Sessions (TERM-135): the sessions found in the agents' own lists fold apart from the
 * person's own; one is theirs again while it is shown, while its agent works or asks, and for
 * good once opened here; one kept from before localixd said where it came from stays theirs.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionOrigin, SessionRow, TurnState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'

import { othersName, splitOthers } from '../src/home/other-sessions.tsx'

const row = (id: string, origin: SessionOrigin, turn: TurnState = 'idle'): SessionRow => ({
  id: sessionId(id) as SessionRow['id'],
  title: id,
  cwd: '/w',
  harness: null,
  turn,
  updatedAt: 1,
  origin,
})

const ids = (rows: readonly SessionRow[]) => rows.map((each) => each.id as string)

describe('other sessions', () => {
  test('found ones fold apart; made and unknown ones stay, in order', () => {
    const rows = [row('a', 'made'), row('b', 'found'), row('c', 'unknown'), row('d', 'found')]
    const split = splitOthers(rows, new Set(), null)
    expect(ids(split.own)).toEqual(['a', 'c'])
    expect(ids(split.others)).toEqual(['b', 'd'])
  })

  test('a found one is the person own while shown, at work, or once opened here', () => {
    const rows = [row('b', 'found'), row('d', 'found', 'running'), row('e', 'found', 'waiting')]
    expect(ids(splitOthers(rows, new Set(), 'b').own)).toEqual(['b', 'd', 'e'])
    expect(ids(splitOthers(rows, new Set(['b']), null).others)).toEqual([])
  })

  test('says how many', () => {
    expect(othersName(1)).toBe('1 Other Session')
    expect(othersName(12)).toBe('12 Other Sessions')
  })
})

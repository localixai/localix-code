/**
 * The one rule a host's Git becomes the chips' view by: an empty branch is none, counts are whole
 * and never below 0, and lines a host did not count stay unsaid.
 */
import { expect, test } from 'bun:test'

import { gitViewOf } from '../src/index.ts'

test('a host read is checked field by field', () => {
  expect(gitViewOf({ branch: 'main', head: 'abc1234', ahead: 2.7, behind: -1, added: 5 })).toEqual({
    branch: 'main',
    head: 'abc1234',
    ahead: 2,
    behind: 0,
    added: 5,
    removed: null,
  })
  expect(gitViewOf({ branch: '', head: 7, ahead: Number.NaN })).toEqual({
    branch: null,
    head: '',
    ahead: 0,
    behind: 0,
    added: null,
    removed: null,
  })
})

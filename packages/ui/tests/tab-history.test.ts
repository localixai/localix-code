/**
 * The session's history (⌘Y), a list of a project's tabs: what was closed, the last first, then
 * what is open, the last opened first; a closed one picked opens again in front and leaves the
 * closed ones.
 */
import { expect, test } from 'bun:test'

import type { Doc } from '../src/workspace/docs.ts'
import { closed, docKey, NO_DOCS, opened } from '../src/workspace/docs.ts'
import { historyOf, reopenedOf } from '../src/workspace/tab-history.ts'

const a: Doc = { kind: 'file', path: 'a.ts' }
const b: Doc = { kind: 'file', path: 'b.ts' }
const c: Doc = { kind: 'diff', path: 'c.ts' }
const t: Doc = { kind: 'terminal', id: 't1' }

test('closed ones first, the last closed first, then the open ones, the newest first', () => {
  const open = opened(opened(opened(opened(NO_DOCS, a), b), t), c)
  const now = [a, t, b].reduce((docs, doc) => closed(docs, docKey(doc)), open)
  expect(historyOf(now).map((past) => [past.key, past.closed])).toEqual([
    [docKey(b), true],
    [docKey(a), true],
    [docKey(c), false],
  ])
})

test('a closed one picked opens again in front and is no longer closed', () => {
  const now = closed(opened(opened(NO_DOCS, a), b), docKey(a))
  const back = reopenedOf(now, docKey(a))
  expect(back.front).toBe(docKey(a))
  expect(back.closed).toBeUndefined()
  expect(historyOf(back).every((past) => !past.closed)).toBe(true)
  expect(reopenedOf(now, 'f:none')).toBe(now)
})

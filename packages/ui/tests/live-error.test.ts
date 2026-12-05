/**
 * The chat's live failure: the session's own last error notice while nothing follows it and no
 * turn runs.
 */
import { expect, test } from 'bun:test'

import type { Item } from '@localix-code/contracts'

import { liveError } from '../src/lib/live-error.ts'

const parts = [{ kind: 'text' as const, text: 'list the files' }]
const failed = { kind: 'notice', id: 'n1', subagent: null, level: 'error', text: 'x', retry: parts }
const reply = { kind: 'text', id: 't1', subagent: null, markdown: 'done', streaming: false }
const items = (...list: object[]) => list as unknown as Item[]

test('the last error notice is live while the chat is idle', () => {
  expect(liveError(items(reply, failed), true)?.text).toBe('x')
})

test('nothing is live while a turn runs, once something follows, or for a quieter notice', () => {
  expect(liveError(items(failed), false)).toBeNull()
  expect(liveError(items(failed, reply), true)).toBeNull()
  expect(liveError(items({ ...failed, level: 'warning' }), true)).toBeNull()
  expect(liveError(items({ ...failed, subagent: 'call-1' }), true)).toBeNull()
  expect(liveError([], true)).toBeNull()
})

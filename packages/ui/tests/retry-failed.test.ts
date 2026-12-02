/**
 * Retry under a failed reply: offered for the message the last notice holds, and for nothing
 * once anything follows that notice.
 */
import { expect, test } from 'bun:test'

import type { Item } from '@localix-code/contracts'

import { retryOf } from '../src/session/retry-failed.tsx'

const parts = [{ kind: 'text' as const, text: 'list the files' }]
const failed = { kind: 'notice', id: 'n1', subagent: null, level: 'error', text: 'x', retry: parts }
const plain = { ...failed, id: 'n2', retry: null }
const reply = { kind: 'text', id: 't1', subagent: null, markdown: 'done', streaming: false }

test("the last notice's message is offered again", () => {
  expect(retryOf([failed] as unknown as Item[])).toEqual(parts)
})

test('nothing is offered once something follows, or for a notice with no message', () => {
  expect(retryOf([failed, reply] as unknown as Item[])).toBeNull()
  expect(retryOf([plain] as unknown as Item[])).toBeNull()
  expect(retryOf([])).toBeNull()
})

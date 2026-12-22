/**
 * Fallback for `diff.open` when `live.patches` has no entry for the tool/path (such as after
 * replay or reconnect): the diff opens from the hunks already held on the tool item.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionView } from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'

import { init } from '../src/client.ts'
import { onDiffOpen } from '../src/diff.ts'
import { begin } from '../src/tx.ts'
import { must, SID } from './support/driver.ts'

const TOOL = must(itemId('call-1'))

function sessionWithDiff(): SessionView {
  return {
    id: SID,
    title: '',
    cwd: '/w',
    harness: null,
    open: 'live',
    turn: { state: 'idle', since: null, stopReason: null },
    asks: [],
    options: [],
    commands: [],
    plan: [],
    usage: null,
    history: 'complete',
    queue: [],
    queueHeld: false,
    suggestions: [],
    subagents: [],
    background: [],
    items: [
      {
        kind: 'tool',
        id: TOOL,
        title: 'Edit a.ts',
        tool: 'edit',
        status: 'completed',
        locations: [],
        input: null,
        output: null,
        cancellable: false,
        rest: 'here',
        parent: null,
        subagent: null,
        startedAt: 1,
        endedAt: 2,
        body: [
          {
            kind: 'diff',
            files: [
              {
                path: '/w/src/a.ts',
                from: null,
                op: 'modify',
                added: 1,
                removed: 1,
                hunks: [
                  {
                    header: '@@ -1,1 +1,1 @@',
                    lines: [
                      { kind: 'removed', old: 1, new: null, text: 'const x = 1' },
                      { kind: 'added', old: null, new: 1, text: 'const x = 2' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  }
}

describe('diff fallback', () => {
  test('diff.open uses hunks on the tool body when live.patches is empty', () => {
    const base = init(null, 0).state
    const tx = begin({ ...base, view: { ...base.view, open: { [SID]: sessionWithDiff() } } }, 10)
    onDiffOpen(tx, { type: 'diff.open', session: SID, tools: [TOOL], path: '/w/src/a.ts' })
    expect(tx.effects).toEqual([
      {
        kind: 'diff',
        path: '/w/src/a.ts',
        title: 'a.ts',
        before: 'const x = 1\n',
        after: 'const x = 2\n',
      },
    ])
  })
})

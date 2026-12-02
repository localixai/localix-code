/**
 * A tool line's words: subjects, titles, states and a chain's summary.
 */
import { expect, test } from 'bun:test'

import type { ItemId } from '@localix-code/contracts'

import { toRows } from '../src/lib/rows.ts'
import {
  chainFace,
  chainFacts,
  liveLine,
  stepState,
  summarize,
  toolSubject,
  toolTitle,
} from '../src/lib/tool-face.ts'
import { id, tool } from './support/items.ts'

const NONE: ReadonlySet<ItemId> = new Set()

function steps(...tools: ReturnType<typeof tool>[]) {
  const row = toRows(tools)[0]
  if (!row || !('steps' in row)) throw new Error('no chain')
  return row.steps
}

test('the subject is a command, a place relative to the folder, or an input key', () => {
  const run = tool('r', {
    body: [
      { kind: 'terminal', terminal: 't', command: 'bun test', cwd: null, output: '', exit: null },
    ],
  })
  expect(toolSubject(run, '/w')).toBe('bun test')
  expect(toolSubject(tool('p', { locations: [{ path: '/w/src/a.ts', line: 3 }] }), '/w')).toBe(
    'src/a.ts',
  )
  expect(toolSubject(tool('g', { input: '{"pattern":"TODO"}' }), '/w')).toBe('TODO')
  expect(toolSubject(tool('cut', { input: '{"pattern":' }), '/w')).toBe('')
})

test('a title repeating its subject gives way to the verb', () => {
  expect(toolTitle(tool('x', { title: 'src/a.ts', tool: 'edit' }), 'src/a.ts')).toBe('Edit')
  expect(toolTitle(tool('x', { title: 'Edit a.ts', tool: 'edit' }), 'src/a.ts')).toBe('Edit a.ts')
  expect(toolTitle(tool('x', { title: 'Read src/a.ts' }), 'src/a.ts')).toBe('Read')
})

test('states follow the status, a waiting permission first', () => {
  expect(stepState(tool('a', { status: 'running' }), false)).toBe('working')
  expect(stepState(tool('a', { status: 'running' }), true)).toBe('waiting')
  expect(stepState(tool('a', { status: 'cancelled' }), false)).toBe('stopped')
})

test('a summary counts by kind in first-seen order', () => {
  const tools = [
    tool('a'),
    tool('b'),
    tool('c', { tool: 'execute' }),
    tool('d', { tool: 'search' }),
    tool('e', { tool: 'search' }),
  ]
  expect(summarize(tools)).toBe('Read 2 files, ran 1 command, searched 2 patterns')
})

test('a chain names the call at work, then settles to its summary', () => {
  const working = chainFace(
    steps(tool('a'), tool('b', { status: 'running', title: 'Run it', tool: 'execute' })),
    NONE,
    null,
  )
  expect(working).toMatchObject({ title: 'Run it', state: 'working', live: true, elapsed: 0 })
  const done = chainFace(steps(tool('a'), tool('b', { status: 'failed' })), NONE, null)
  expect(done).toMatchObject({ title: 'Read 2 files', state: 'failed', live: false, icon: 'list' })
  const waiting = chainFace(steps(tool('a', { status: 'paused' })), new Set([id('a')]), null)
  expect(waiting).toMatchObject({ state: 'waiting', live: false })
})

test('a running command shows its last printed line', () => {
  const run = tool('r', {
    body: [
      {
        kind: 'terminal',
        terminal: 't',
        command: 'x',
        cwd: null,
        output: '\u001b[32mok\u001b[0m\nstep 2\n\n',
        exit: null,
      },
    ],
  })
  expect(liveLine(run)).toBe('step 2')
  expect(liveLine(tool('n'))).toBeNull()
})

test('a chain counts what ended, what failed and what waits', () => {
  const chain = steps(
    tool('a'),
    tool('b', { status: 'failed' }),
    tool('c', { status: 'running' }),
    tool('d', { status: 'paused' }),
  )
  expect(chainFacts(chain, new Set([id('d')]))).toEqual({
    ended: 2,
    total: 4,
    failed: 1,
    waiting: 1,
  })
})

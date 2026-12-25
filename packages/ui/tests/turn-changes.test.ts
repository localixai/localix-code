/**
 * The end-of-turn summary: per finished turn, the files its completed calls changed with their
 * counts summed, the calls per file (what its diff and undo span), and where it is drawn.
 */
import { expect, test } from 'bun:test'

import type { DiffFile, ToolItem } from '@localix-code/contracts'

import { turnChanges } from '../src/lib/turn-changes.ts'
import { id, text, tool, user } from './support/items.ts'

const diff = (path: string, added: number, removed: number, op: DiffFile['op'] = 'modify') => ({
  path,
  from: null,
  op,
  added,
  removed,
  hunks: [],
})

const edit = (raw: string, files: DiffFile[], fields: Partial<ToolItem> = {}) =>
  tool(raw, { tool: 'edit', body: [{ kind: 'diff', files }], ...fields })

test('a turn sums each file over its calls and keeps every call', () => {
  const items = [
    user('u1'),
    edit('e1', [diff('/w/a.ts', 3, 1), diff('/w/b.ts', 2, 0, 'add')]),
    tool('r1'),
    edit('e2', [diff('/w/a.ts', 4, 2), diff('/w/b.ts', 1, 1)]),
    text('t1'),
  ]
  const [turn, ...rest] = turnChanges(items, false)
  expect(rest).toEqual([])
  expect(turn?.before).toBeNull()
  expect(turn?.tools).toEqual([id('e1'), id('e2')])
  expect(turn?.added).toBe(10)
  expect(turn?.removed).toBe(4)
  expect(turn?.files).toEqual([
    {
      path: '/w/a.ts',
      op: 'modify',
      added: 7,
      removed: 3,
      tools: [id('e1'), id('e2')],
      undone: false,
    },
    {
      path: '/w/b.ts',
      op: 'add',
      added: 3,
      removed: 1,
      tools: [id('e1'), id('e2')],
      undone: false,
    },
  ])
})

test('each turn is its own, drawn before the next message; the running one is left out', () => {
  const items = [
    user('u1'),
    edit('e1', [diff('/w/a.ts', 1, 0)]),
    user('u2'),
    tool('r1'),
    user('u3'),
    edit('e3', [diff('/w/c.ts', 2, 2)]),
  ]
  const running = turnChanges(items, true)
  expect(running.map((turn) => turn.before)).toEqual([id('u2')])
  const ended = turnChanges(items, false)
  expect(ended.map((turn) => turn.before)).toEqual([id('u2'), null])
})

test('a call that failed or still works changed nothing', () => {
  const items = [
    user('u1'),
    edit('e1', [diff('/w/a.ts', 1, 0)], { status: 'failed' }),
    edit('e2', [diff('/w/b.ts', 1, 0)], { status: 'running' }),
  ]
  expect(turnChanges(items, false)).toEqual([])
})

test('a file deleted after it was changed reads as deleted', () => {
  const items = [edit('e1', [diff('/w/a.ts', 1, 0)]), edit('e2', [diff('/w/a.ts', 0, 9, 'delete')])]
  expect(turnChanges(items, false)[0]?.files[0]?.op).toBe('delete')
})

test('a file is put back once every call that changed it was', () => {
  const back = { undone: ['/w/a.ts'] }
  const of = (second: Partial<ToolItem>) =>
    turnChanges(
      [
        user('u1'),
        edit('e1', [diff('/w/a.ts', 1, 0), diff('/w/b.ts', 1, 0)], back),
        edit('e2', [diff('/w/a.ts', 1, 0)], second),
      ],
      false,
    )[0]?.files.map((file) => file.undone)
  expect(of({})).toEqual([false, false])
  expect(of(back)).toEqual([true, false])
})

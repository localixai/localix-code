/**
 * The board over localixd's tasks, pure: the six columns in order, each column's cards by their
 * place, a column of a newer daemon shown apart, archived tasks off the board; a drop asks a move
 * only when the card would land somewhere else; the Doing limit; a card's own facts (who holds
 * it, what the person said sending it back, its quick action); a title is one line.
 */
import { expect, test } from 'bun:test'

import type { TaskView, TasksView } from '@localix-code/contracts'
import { EMPTY_TASKS, OPERATION_ID } from '@localix-code/contracts'

import { ownerOf, quickOf, sentBack } from '../src/board/card-facts.ts'
import {
  columnsOf,
  foldedAtFirst,
  limitOf,
  movedTo,
  operationOf,
  readOf,
  runParts,
  titleOf,
} from '../src/board/lanes.ts'

const task = (id: string, over: Partial<TaskView> = {}): TaskView => ({
  id,
  projectId: 'p1',
  root: '/work/app',
  title: id,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
  archivedAt: null,
  chat: null,
  links: [],
  column: 'backlog',
  order: 1,
  note: null,
  worker: null,
  blocked: null,
  result: null,
  steps: [],
  ...over,
})

const tasksOf = (...list: TaskView[]): TasksView => ({
  ...EMPTY_TASKS,
  byId: Object.fromEntries(list.map((one) => [one.id, one])),
})

test('six columns in order, each by place; a newer column after them; archived off the board', () => {
  const board = columnsOf(
    tasksOf(
      task('a', { column: 'todo', order: 30 }),
      task('b', { column: 'todo', order: 10 }),
      task('c', { column: 'later', order: 1 }),
      task('d', { archivedAt: 3 }),
      task('e', { root: '/work/other' }),
    ),
    '/work/app/',
  )
  expect(board.map((one) => one.column)).toEqual([
    'backlog',
    'todo',
    'doing',
    'review',
    'done',
    'discarded',
    'later',
  ])
  expect(board[1]?.cards.map((one) => one.id)).toEqual(['b', 'a'])
  expect(board[0]?.cards).toEqual([])
  expect(board[6]?.cards.map((one) => one.id)).toEqual(['c'])
})

test('a drop moves a card before another or to the end; where it is already, nothing', () => {
  const column = [task('a', { order: 1 }), task('b', { order: 2 }), task('c', { order: 3 })]
  const [a, b, c] = column as [TaskView, TaskView, TaskView]
  expect(movedTo(c, { column: 'backlog', before: 'a' }, column, 'op1')).toEqual({
    type: 'task.move',
    operation: 'op1',
    task: 'c',
    column: 'backlog',
    before: 'a',
  })
  expect(movedTo(a, { column: 'backlog', before: 'b' }, column, 'op2')).toBeNull()
  expect(movedTo(c, { column: 'backlog', before: null }, column, 'op3')).toBeNull()
  expect(movedTo(b, { column: 'backlog', before: 'b' }, column, 'op4')).toBeNull()
  expect(movedTo(a, { column: 'review', before: null }, [], 'op5')).toMatchObject({
    column: 'review',
    before: null,
  })
})

test('the quiet columns start folded while empty; Todo, Doing and a newer column never', () => {
  expect(foldedAtFirst('backlog', 0)).toBe(true)
  expect(foldedAtFirst('backlog', 2)).toBe(false)
  expect(foldedAtFirst('doing', 0)).toBe(false)
  expect(foldedAtFirst('later', 0)).toBe(false)
})

test('the Doing limit is the project’s as localixd said it, 1 before it did', () => {
  const tasks = tasksOf(task('a'))
  expect(limitOf(tasks, '/work/app')).toBe(1)
  const told: TasksView = {
    ...tasks,
    status: { ...tasks.status, projects: [{ projectId: 'p1', root: '/real/app', doingLimit: 4 }] },
  }
  expect(limitOf(told, '/work/app')).toBe(4)
})

test('a card says who holds it, what the person said sending it back, and its quick action', () => {
  expect(ownerOf(task('a', { column: 'doing' }))).toEqual({ name: 'agent', past: false })
  expect(ownerOf(task('a', { column: 'todo', worker: 'tests' }))).toEqual({
    name: 'tests',
    past: true,
  })
  expect(ownerOf(task('a'))).toBeNull()
  const back = task('a', {
    column: 'todo',
    steps: [{ at: 5, by: 'person', device: 'mac', to: 'todo', text: 'The test fails' }],
  })
  expect(sentBack(back)).toBe('The test fails')
  const told = task('a', {
    column: 'todo',
    steps: [
      { at: 7, by: 'person', device: 'mac', to: 'todo', text: null },
      { at: 7, by: 'person', device: 'mac', to: null, text: 'Two coupons' },
    ],
  })
  expect(sentBack(told)).toBe('Two coupons')
  expect(sentBack(task('a', { column: 'todo' }))).toBeNull()
  expect(quickOf(task('a'))).toMatchObject({ label: 'Move to Todo', move: 'todo' })
  expect(quickOf(task('a', { column: 'done' }))).toMatchObject({ label: 'Reopen', move: 'todo' })
  expect(quickOf(task('a', { column: 'doing', blocked: 'No key' }))).toMatchObject({
    act: 'unblock',
  })
  expect(quickOf(task('a', { column: 'todo' }))).toMatchObject({ label: 'Run in Chat', act: 'run' })
  expect(quickOf(task('a', { column: 'review' }))).toBeNull()
})

test('operation ids are ones localixd takes, never the same twice', () => {
  const ids = [operationOf(1), operationOf(1), operationOf()]
  for (const id of ids) expect(OPERATION_ID.test(id)).toBe(true)
  expect(new Set(ids).size).toBe(3)
})

test('a title is one line of at most 200 characters; blank is none', () => {
  expect(titleOf('  Fix\n the   login ')).toBe('Fix the login')
  expect(titleOf(' \n ')).toBeNull()
  expect(Array.from(titleOf('x'.repeat(300)) ?? '').length).toBe(200)
})

const withPhase = (phase: 'loading' | 'ready' | 'failed'): TasksView => ({
  ...EMPTY_TASKS,
  status: {
    ...EMPTY_TASKS.status,
    listings: [{ root: '/work/app', shelf: 'active', phase }],
  },
})
test('the board reads as loading until its list is, failed when it failed', () => {
  expect(readOf(EMPTY_TASKS, '/work/app')).toBe('loading')
  expect(readOf(withPhase('ready'), '/work/app')).toBe('ready')
  expect(readOf(withPhase('failed'), '/work/app')).toBe('failed')
})

test('a card run in a chat sends its chip first', () => {
  expect(runParts(task('a'))).toContainEqual({
    kind: 'ref',
    ref: { kind: 'card', card: 'a', label: 'a' },
  })
})

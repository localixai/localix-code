/**
 * The board's fields and the person's acts on it (TERM-118 E6.6): a task is read with its column
 * (one this client does not know kept as it came), place, note, worker, block, result and steps;
 * each act is the person's change at the revision held; a refused change names its operation so the
 * page keeps what was written; the project's Doing limit is read from its list, set, and taken from
 * what the daemon tells.
 */
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'
import { act, cursor, entry, follow, listed, SHOP, sentParams, tasks } from './support/work.ts'

const PERSON = { kind: 'person' } as const

function board(...work: object[]): Driver {
  const driver = new Driver().ready()
  follow(driver)
  listed(driver, work, 3)
  return driver
}

const lastUpdate = (driver: Driver) => sentParams(driver, '_ai.localix/work/update').at(-1)

describe('a task on the board', () => {
  test('is read with its column, place, note, worker, block, result and steps', () => {
    const steps = [
      { at: '2026-12-12T10:00:00Z', by: { kind: 'person' }, device: 'local', to: 'backlog' },
      {
        at: '2026-12-12T10:05:00Z',
        by: { kind: 'worker', name: 'tests' },
        device: 'mac',
        to: 'doing',
      },
      { at: '2026-12-12T10:06:00Z', by: { kind: 'robot' }, device: 'mac', text: 'Looked' },
    ]
    const driver = board(
      entry('a', 3, {
        column: 'doing',
        order: 5,
        note: 'Two lines\nof note',
        worker: 'tests',
        blocked: 'No key',
        steps,
      }),
      entry('b', 1, { column: 'someday', order: 1 }),
    )
    const a = tasks(driver).byId['a']
    expect(a).toMatchObject({
      column: 'doing',
      order: 5,
      note: 'Two lines\nof note',
      worker: 'tests',
      blocked: 'No key',
      result: null,
    })
    expect(a?.steps.map((step) => [step.by, step.to, step.text])).toEqual([
      ['person', 'backlog', null],
      ['tests', 'doing', null],
      ['robot', null, 'Looked'],
    ])
    expect(tasks(driver).byId['b']?.column).toBe('someday')
  })
})

describe('the person', () => {
  test('moves a task to any column, before another or at its end, as the person', () => {
    const driver = board(entry('a', 2), entry('b', 1, { column: 'todo' }))
    act(driver, { type: 'task.move', operation: 'm1', task: 'a', column: 'todo', before: 'b' })
    expect(lastUpdate(driver)).toEqual({
      operationId: 'm1',
      workId: 'a',
      revision: 2,
      column: 'todo',
      before: 'b',
      actor: PERSON,
    })
    act(driver, { type: 'task.move', operation: 'm2', task: 'b', column: 'done', before: null })
    expect(lastUpdate(driver)).toEqual({
      operationId: 'm2',
      workId: 'b',
      revision: 1,
      column: 'done',
      actor: PERSON,
    })
  })

  test('sends a task back to the top of Todo with what is wrong, its block and result cleared', () => {
    const driver = board(
      entry('a', 4, { column: 'review', result: 'Did it', blocked: 'Waits' }),
      entry('t1', 1, { column: 'todo', order: 20 }),
      entry('t0', 1, { column: 'todo', order: 10 }),
    )
    act(driver, { type: 'task.sendBack', operation: 's1', task: 'a', text: ' The test fails ' })
    expect(lastUpdate(driver)).toEqual({
      operationId: 's1',
      workId: 'a',
      revision: 4,
      column: 'todo',
      before: 't0',
      comment: 'The test fails',
      blocked: '',
      result: '',
      actor: PERSON,
    })
  })

  test('writes a note, comments and unblocks', () => {
    const driver = board(entry('a', 1, { blocked: 'Waits' }))
    act(driver, { type: 'task.note', operation: 'n1', task: 'a', note: 'Line one\nline two' })
    expect(lastUpdate(driver)).toMatchObject({ note: 'Line one\nline two', actor: PERSON })
    driver.answer('_ai.localix/work/update', { work: entry('a', 2, { blocked: 'Waits' }) })
    act(driver, { type: 'task.comment', operation: 'c1', task: 'a', text: 'Looks right' })
    expect(lastUpdate(driver)).toMatchObject({ comment: 'Looks right' })
    driver.answer('_ai.localix/work/update', { work: entry('a', 3, { blocked: 'Waits' }) })
    act(driver, { type: 'task.unblock', operation: 'u1', task: 'a' })
    expect(lastUpdate(driver)).toMatchObject({ blocked: '' })
  })
})

describe('the person’s change', () => {
  test('whose change met another sees the task as it is now, the change named as refused', () => {
    const driver = board(entry('a', 1))
    act(driver, { type: 'task.note', operation: 'n1', task: 'a', note: 'Mine' })
    driver.fail('_ai.localix/work/update', -32013, 'conflict', {
      work: entry('a', 2, { note: 'Theirs' }),
    })
    expect(tasks(driver).byId['a']?.note).toBe('Theirs')
    expect(tasks(driver).status.refused).toBe('n1')
    expect(tasks(driver).status.problem).toBe(
      'The task was changed elsewhere; it shows as it is now.',
    )
    act(driver, { type: 'task.note', operation: 'n2', task: 'a', note: 'Mine' })
    expect(tasks(driver).status.refused).toBeNull()
  })

  test('whose change was kept sees it named as answered, the newest last', () => {
    const driver = board(entry('a', 1))
    act(driver, { type: 'task.comment', operation: 'c1', task: 'a', text: 'Looks right' })
    driver.answer('_ai.localix/work/update', { work: entry('a', 2) })
    expect(tasks(driver).status.answered).toEqual(['c1'])
    expect(tasks(driver).status.pending).toEqual([])
  })

  test('whose two quick changes of one task go one after the other, never meeting', () => {
    const driver = board(entry('a', 1))
    act(driver, { type: 'task.note', operation: 'n1', task: 'a', note: 'Mine' })
    act(driver, { type: 'task.comment', operation: 'c1', task: 'a', text: 'And this' })
    expect(sentParams(driver, '_ai.localix/work/update')).toHaveLength(1)
    driver.answer('_ai.localix/work/update', { work: entry('a', 2, { note: 'Mine' }) })
    expect(lastUpdate(driver)).toMatchObject({
      operationId: 'c1',
      revision: 2,
      comment: 'And this',
    })
    driver.answer('_ai.localix/work/update', { work: entry('a', 3, { note: 'Mine' }) })
    expect(tasks(driver).status.answered).toEqual(['n1', 'c1'])
  })

  test('is told the daemon’s reason for a refusal', () => {
    const driver = board(entry('a', 1))
    act(driver, { type: 'task.move', operation: 'm1', task: 'a', column: 'done', before: null })
    driver.fail('_ai.localix/work/update', -32602, 'Invalid params', { reason: 'only a person' })
    expect(tasks(driver).status.problem).toBe('The task could not be changed: only a person')
  })
})

describe('the Doing limit', () => {
  test('is read with the list, set by the person, and taken from what the daemon tells', () => {
    const driver = board(entry('a', 1))
    expect(tasks(driver).status.projects).toEqual([
      { projectId: 'proj-shop', root: SHOP, doingLimit: 1 },
    ])
    act(driver, { type: 'task.limit', operation: 'l1', root: SHOP, doing: 3 })
    expect(sentParams(driver, '_ai.localix/work/limit')).toEqual([
      { operationId: 'l1', root: SHOP, doing: 3 },
    ])
    driver.answer('_ai.localix/work/limit', {
      project: { projectId: 'proj-shop', root: '/real/shop', doingLimit: 3 },
    })
    expect(tasks(driver).status.projects).toEqual([
      { projectId: 'proj-shop', root: '/real/shop', doingLimit: 3 },
    ])
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/work/projectChanged',
      params: {
        project: { projectId: 'proj-shop', root: '/real/shop', doingLimit: 5 },
        cursor: cursor(9),
      },
    })
    expect(tasks(driver).status.projects[0]?.doingLimit).toBe(5)
    expect(tasks(driver).status.pending).toEqual([])
  })
})

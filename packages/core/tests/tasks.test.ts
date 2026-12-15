/**
 * The tasks a page follows and changes (TERM-118 E6.1): a project's lists read page by page once
 * the daemon is ready, the archived ones apart, a list let go taking its tasks with it; a change
 * sent with the page's operation id at the revision held, its answer shown, a meeting with another
 * change showing the task as it is now, and nothing sent while there is no connection.
 */
import { sessionId } from '@localix-code/contracts'
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'
import {
  act,
  entry,
  follow,
  gone,
  ids,
  listed,
  NOTES,
  SHOP,
  sentParams,
  tasks,
} from './support/work.ts'

const PERSON = { kind: 'person' } as const

const listedShop = (driver: Driver) => {
  follow(driver)
  listed(driver, [entry('a', 2), entry('b', 1)], 3)
}

describe('a list followed', () => {
  test('is read once the daemon is ready, page by page, then ready', () => {
    const driver = new Driver()
    follow(driver)
    expect(driver.count('_ai.localix/work/list')).toBe(0)
    driver.ready()
    expect(sentParams(driver, '_ai.localix/work/list')).toEqual([{ root: SHOP }])
    listed(driver, [entry('a', 2)], 3, 'page-2')
    expect(tasks(driver).status.listings).toEqual([
      { root: SHOP, shelf: 'active', phase: 'loading' },
    ])
    expect(driver.last('_ai.localix/work/list')?.params).toEqual({ root: SHOP, page: 'page-2' })
    listed(driver, [entry('b', 1)], 4)
    expect(ids(driver)).toEqual(['a', 'b'])
    expect(tasks(driver).byId['a']).toMatchObject({
      projectId: 'proj-shop',
      revision: 2,
      chat: null,
    })
    expect(tasks(driver).status.listings[0]?.phase).toBe('ready')
  })

  test('of archived tasks is asked apart', () => {
    const driver = new Driver().ready()
    follow(driver, SHOP, 'archived')
    expect(driver.last('_ai.localix/work/list')?.params).toEqual({ root: SHOP, archived: true })
  })

  test('let go takes out the tasks no other list holds', () => {
    const driver = new Driver().ready()
    listedShop(driver)
    follow(driver, NOTES)
    listed(driver, [entry('n', 1, { root: NOTES })], 4)
    act(driver, { type: 'tasks.unfollow', root: SHOP, shelf: 'active' })
    expect(ids(driver)).toEqual(['n'])
    expect(tasks(driver).status.listings.map((listing) => listing.root)).toEqual([NOTES])
  })

  test('that failed says so, and keeps what it held', () => {
    const driver = new Driver().ready()
    follow(driver)
    driver.fail('_ai.localix/work/list', -32602, 'no such folder')
    expect(tasks(driver).status.listings[0]?.phase).toBe('failed')
  })

  test('reads a task’s chat and links; a link of an unknown kind is left out', () => {
    const driver = new Driver().ready()
    follow(driver)
    const resources = [
      { kind: 'file', path: 'src/login.rs' },
      { kind: 'gitBranch', branch: 'fix/login' },
      { kind: 'terminal', terminalId: 't-1' },
      { kind: 'ticket', url: 'https://example.com/1' },
    ]
    listed(driver, [entry('a', 1, { sessionId: 's-1', resources })], 2)
    expect(tasks(driver).byId['a']).toMatchObject({
      chat: 's-1',
      links: [
        { kind: 'file', path: 'src/login.rs' },
        { kind: 'gitBranch', repo: null, branch: 'fix/login' },
        { kind: 'terminal', terminal: 't-1' },
      ],
    })
  })
})

describe('a change', () => {
  test('to make a task is sent with the page’s operation id and shown when answered', () => {
    const driver = new Driver().ready()
    listedShop(driver)
    act(driver, {
      type: 'task.create',
      operation: 'op-1',
      root: SHOP,
      title: 'Review',
      chat: sessionId('s-1'),
      column: null,
    })
    expect(driver.last('_ai.localix/work/create')?.params).toEqual({
      operationId: 'op-1',
      actor: PERSON,
      root: SHOP,
      title: 'Review',
      sessionId: 's-1',
    })
    expect(tasks(driver).status.pending).toEqual([
      { operation: 'op-1', task: null, state: 'sent', retry: false },
    ])
    driver.answer('_ai.localix/work/create', { work: entry('c', 1, { title: 'Review' }) })
    expect(tasks(driver).byId['c']?.title).toBe('Review')
    expect(tasks(driver).status.pending).toEqual([])
  })

  test('of a task is sent at the revision held', () => {
    const driver = new Driver().ready()
    listedShop(driver)
    act(driver, { type: 'task.rename', operation: 'op-2', task: 'a', title: 'Ship it' })
    act(driver, { type: 'task.archive', operation: 'op-3', task: 'b', archived: true })
    act(driver, { type: 'task.chat', operation: 'op-4', task: 'b', chat: null })
    act(driver, {
      type: 'task.link',
      operation: 'op-5',
      task: 'a',
      add: [{ kind: 'gitBranch', repo: 'vendored', branch: 'fix/x' }],
      remove: [{ kind: 'terminal', terminal: 't-1' }],
    })
    // A second change of a task waits for the first's answer (`tasks-board.test.ts`).
    expect(sentParams(driver, '_ai.localix/work/update')).toEqual([
      { operationId: 'op-2', actor: PERSON, workId: 'a', revision: 2, title: 'Ship it' },
      { operationId: 'op-3', actor: PERSON, workId: 'b', revision: 1, archived: true },
    ])
  })
})

describe('a change of links', () => {
  test('sends only the lists it has, since the daemon takes none empty', () => {
    const driver = new Driver().ready()
    listedShop(driver)
    act(driver, {
      type: 'task.link',
      operation: 'op-9',
      task: 'a',
      add: [{ kind: 'file', path: 'a.rs' }],
      remove: [],
    })
    expect(driver.last('_ai.localix/work/update')?.params).toEqual({
      operationId: 'op-9',
      actor: PERSON,
      workId: 'a',
      revision: 2,
      addResources: [{ kind: 'file', path: 'a.rs' }],
    })
    act(driver, { type: 'task.link', operation: 'op-10', task: 'a', add: [], remove: [] })
    expect(driver.count('_ai.localix/work/update')).toBe(1)
  })
})

describe('a change that meets another', () => {
  test('shows the task as it is now, and says so', () => {
    const driver = new Driver().ready()
    listedShop(driver)
    act(driver, { type: 'task.rename', operation: 'op-2', task: 'a', title: 'Mine' })
    driver.fail('_ai.localix/work/update', -32013, 'changed', {
      work: entry('a', 3, { title: 'Theirs' }),
    })
    expect(tasks(driver).byId['a']).toMatchObject({ title: 'Theirs', revision: 3 })
    expect(tasks(driver).status.problem).toBe(
      'The task was changed elsewhere; it shows as it is now.',
    )
    expect(tasks(driver).status.pending).toEqual([])
    expect(driver.count('_ai.localix/work/update')).toBe(1)
  })

  test('refused otherwise is said, the task left as held', () => {
    const driver = new Driver().ready()
    listedShop(driver)
    act(driver, { type: 'task.rename', operation: 'op-2', task: 'a', title: 'x' })
    driver.fail('_ai.localix/work/update', -32003, 'not allowed')
    expect(tasks(driver).status.problem).toBe('The task could not be changed: not allowed')
    expect(tasks(driver).byId['a']?.revision).toBe(2)
  })
})

describe('a change, refused or gone', () => {
  test('to delete takes the task out, and a late page never brings it back', () => {
    const driver = new Driver().ready()
    follow(driver)
    listed(driver, [entry('a', 2)], 3, 'page-2')
    act(driver, { type: 'task.delete', operation: 'op-6', task: 'a' })
    expect(driver.last('_ai.localix/work/delete')?.params).toEqual({
      operationId: 'op-6',
      actor: PERSON,
      workId: 'a',
      revision: 2,
    })
    driver.answer('_ai.localix/work/delete', { deleted: gone('a', 3) })
    expect(ids(driver)).toEqual([])
    listed(driver, [entry('a', 2)], 4)
    expect(ids(driver)).toEqual([])
  })

  test('of a task no longer held, or with no connection, is not sent and is said', () => {
    const driver = new Driver().ready()
    listedShop(driver)
    act(driver, { type: 'task.rename', operation: 'op-7', task: 'zzz', title: 'x' })
    expect(tasks(driver).status.problem).toBe('That task is no longer here.')
    const offline = new Driver()
    act(offline, {
      type: 'task.create',
      operation: 'op-8',
      root: SHOP,
      title: 'x',
      chat: null,
      column: null,
    })
    expect(offline.count('_ai.localix/work/create')).toBe(0)
    expect(tasks(offline).status.problem).toBe(
      'Not connected to the machine; the change was not sent.',
    )
  })
})

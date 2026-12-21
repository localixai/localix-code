/**
 * The tasks kept current across changes and drops (TERM-118 E6.2, TERM-161): a note taken by
 * revision, every list read again whole after a drop with what is shown kept until it ends and
 * what is gone taken out then, a change whose answer was lost marked unsure and sent again only
 * as it was, and two projects read side by side while their tasks change between pages.
 */
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'
import {
  act,
  changed,
  cursor,
  deleted,
  dropAndReconnect,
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

const shopListed = () => {
  const driver = new Driver().ready()
  follow(driver)
  listed(driver, [entry('a', 2), entry('b', 1)], 3)
  return driver
}

describe('a note from the daemon', () => {
  test('is taken only past the revision held', () => {
    const driver = shopListed()
    changed(driver, entry('a', 4, { title: 'New' }), 5)
    changed(driver, entry('a', 3, { title: 'Old' }), 6)
    expect(tasks(driver).byId['a']).toMatchObject({ title: 'New', revision: 4 })
    deleted(driver, gone('b', 2), 7)
    expect(ids(driver)).toEqual(['a'])
  })

  test('of a project no list follows is let go', () => {
    const driver = shopListed()
    changed(driver, entry('x', 1, { root: '/elsewhere' }), 5)
    expect(ids(driver)).toEqual(['a', 'b'])
  })

  test('of a deletion keeps a task changed after it from coming back late', () => {
    const driver = shopListed()
    deleted(driver, gone('a', 3), 5)
    changed(driver, entry('a', 2), 6)
    expect(ids(driver)).toEqual(['b'])
  })
})

describe('back after a drop', () => {
  test('each list is read again whole; what is shown stays until it ends, what is gone goes', () => {
    const driver = shopListed()
    const lists = sentParams(driver, '_ai.localix/work/list').length
    dropAndReconnect(driver)
    expect(sentParams(driver, '_ai.localix/work/list')).toHaveLength(lists + 1)
    expect(driver.last('_ai.localix/work/list')?.params).toEqual({ root: SHOP })
    expect(ids(driver)).toEqual(['a', 'b'])
    listed(driver, [entry('b', 1), entry('c', 1)], 9)
    expect(ids(driver)).toEqual(['b', 'c'])
  })

  test('a task a note names while the list is read again stays', () => {
    const driver = shopListed()
    dropAndReconnect(driver)
    listed(driver, [entry('a', 2)], 9, 'page-2')
    changed(driver, entry('d', 1), 10)
    listed(driver, [], 11)
    expect(ids(driver)).toEqual(['a', 'd'])
  })

  test('an archived list keeps its own tasks when the active one is read', () => {
    const driver = shopListed()
    follow(driver, SHOP, 'archived')
    listed(driver, [entry('z', 5, { archivedAt: '2026-12-12T11:00:00.000Z' })], 6)
    dropAndReconnect(driver)
    const [active, archived] = sentParams(driver, '_ai.localix/work/list').slice(-2)
    expect([active, archived]).toEqual([{ root: SHOP }, { root: SHOP, archived: true }])
    const asked = driver
      .sent()
      .filter((sent) => sent.method === '_ai.localix/work/list')
      .slice(-2)
    driver.line({
      jsonrpc: '2.0',
      id: asked[0]?.id,
      result: { projectId: 'proj-shop', doingLimit: 1, work: [entry('a', 2)], cursor: cursor(7) },
    })
    expect(ids(driver)).toEqual(['a', 'z'])
  })

  test('an answer read before the drop is not taken', () => {
    const driver = new Driver().ready()
    follow(driver)
    const before = driver.last('_ai.localix/work/list')
    dropAndReconnect(driver)
    driver.line({
      jsonrpc: '2.0',
      id: before?.id,
      result: { projectId: 'proj-shop', doingLimit: 1, work: [entry('old', 1)], cursor: cursor(1) },
    })
    expect(ids(driver)).toEqual([])
  })
})

describe('a change whose answer the drop lost', () => {
  test('is unsure, never sent again by itself, and sent again only as it was', () => {
    const driver = shopListed()
    act(driver, { type: 'task.rename', operation: 'op-1', task: 'a', title: 'Mine' })
    dropAndReconnect(driver)
    expect(tasks(driver).status.pending).toEqual([
      { operation: 'op-1', task: 'a', state: 'unsure', retry: true },
    ])
    expect(driver.count('_ai.localix/work/update')).toBe(1)
    listed(driver, [entry('a', 3, { title: 'Mine' }), entry('b', 1)], 8)
    act(driver, { type: 'task.retry', operation: 'op-1' })
    expect(sentParams(driver, '_ai.localix/work/update')).toEqual([
      { operationId: 'op-1', actor: PERSON, workId: 'a', revision: 2, title: 'Mine' },
      { operationId: 'op-1', actor: PERSON, workId: 'a', revision: 2, title: 'Mine' },
    ])
    driver.answer('_ai.localix/work/update', { work: entry('a', 3, { title: 'Mine' }) })
    expect(tasks(driver).status.pending).toEqual([])
    expect(tasks(driver).byId['a']?.revision).toBe(3)
  })

  test('to make a task is not offered again; it can be let go', () => {
    const driver = shopListed()
    act(driver, {
      type: 'task.create',
      operation: 'op-2',
      root: SHOP,
      title: 'New',
      chat: null,
      column: null,
    })
    dropAndReconnect(driver)
    expect(tasks(driver).status.pending).toEqual([
      { operation: 'op-2', task: null, state: 'unsure', retry: false },
    ])
    act(driver, { type: 'task.retry', operation: 'op-2' })
    expect(driver.count('_ai.localix/work/create')).toBe(1)
    act(driver, { type: 'task.dismiss', operation: 'op-2' })
    expect(tasks(driver).status.pending).toEqual([])
  })
})

describe('two projects read side by side', () => {
  test('stay right while their tasks change between pages', () => {
    const driver = new Driver().ready()
    follow(driver, SHOP)
    const shopFirst = driver.last('_ai.localix/work/list')
    follow(driver, NOTES)
    listed(driver, [entry('n1', 1, { root: NOTES })], 4, 'notes-2')
    const notesSecond = driver.last('_ai.localix/work/list')
    driver.line({
      jsonrpc: '2.0',
      id: shopFirst?.id,
      result: {
        projectId: 'proj-shop',
        doingLimit: 1,
        work: [entry('a', 2)],
        cursor: cursor(3),
        nextPage: 'shop-2',
      },
    })
    const shopSecond = driver.last('_ai.localix/work/list')
    // Between pages: a shop task is deleted, a notes task changes, a new shop task is made.
    deleted(driver, gone('b', 4), 5)
    changed(driver, entry('n2', 3, { root: NOTES }), 6)
    changed(driver, entry('c', 1), 7)
    driver.line({
      jsonrpc: '2.0',
      id: shopSecond?.id,
      result: { projectId: 'proj-shop', doingLimit: 1, work: [entry('b', 3)], cursor: cursor(5) },
    })
    driver.line({
      jsonrpc: '2.0',
      id: notesSecond?.id,
      result: {
        projectId: 'proj-notes',
        doingLimit: 1,
        work: [entry('n2', 2, { root: NOTES })],
        cursor: cursor(8),
      },
    })
    expect(ids(driver)).toEqual(['a', 'c', 'n1', 'n2'])
    expect(tasks(driver).byId['n2']?.revision).toBe(3)
    expect(tasks(driver).status.listings.map((listing) => listing.phase)).toEqual([
      'ready',
      'ready',
    ])
  })
})

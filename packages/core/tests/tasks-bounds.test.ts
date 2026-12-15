/**
 * The tasks at their edges (TERM-118 E6.2): the deletions remembered are bounded, and letting the
 * older ones go also lets go every page still on its way, so none brings back a task deleted; a
 * grant that changed reads the tasks again, so a link the device may no longer see goes though the
 * task's revision did not move.
 */
import { describe, expect, test } from 'bun:test'

import { GONE_KEPT } from '../src/tasks/state.ts'
import { Driver } from './support/driver.ts'
import { GRANT } from './support/fixtures.ts'
import { deleted, entry, follow, gone, ids, listed, SHOP, tasks } from './support/work.ts'

describe('the deletions remembered', () => {
  test('let go past their bound never let a page on its way bring a task back', () => {
    const driver = new Driver().ready()
    follow(driver)
    listed(driver, [entry('b', 1)], 2, 'page-2')
    const second = driver.last('_ai.localix/work/list')
    deleted(driver, gone('a', 2), 3)
    for (let n = 0; n < GONE_KEPT; n += 1) deleted(driver, gone(`x${n}`, 1), 4 + n)
    driver.line({
      jsonrpc: '2.0',
      id: second?.id,
      result: {
        projectId: 'proj-shop',
        doingLimit: 1,
        work: [entry('a', 1)],
        cursor: 'run00001:2',
      },
    })
    expect(ids(driver)).toEqual(['b'])
    // The list is read again from its first page, in the new generation.
    expect(driver.last('_ai.localix/work/list')?.params).toEqual({ root: SHOP })
    listed(driver, [entry('b', 1)], 9000)
    expect(tasks(driver).status.listings[0]?.phase).toBe('ready')
  })
})

describe('a grant that changed', () => {
  test('reads the tasks again, and a link no longer seen goes at the same revision', () => {
    const driver = new Driver().ready()
    follow(driver)
    const terminal = { kind: 'terminal', terminalId: 't-1' }
    const file = { kind: 'file', path: 'a.rs' }
    listed(driver, [entry('a', 2, { resources: [file, terminal] })], 3)
    expect(tasks(driver).byId['a']?.links).toHaveLength(2)
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/access/changed',
      params: { access: { device: 'local', name: 'This machine', decisions: GRANT } },
    })
    expect(ids(driver)).toEqual([])
    listed(driver, [entry('a', 2, { resources: [file] })], 4)
    expect(tasks(driver).byId['a']?.links).toEqual([{ kind: 'file', path: 'a.rs' }])
  })
})

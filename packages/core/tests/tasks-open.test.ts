/**
 * A task opened as the place of work (TERM-118 E6.3): its project made the workspace's folder and
 * nothing else started or read; its chat resumed as any chat is, once however often it is
 * opened; its terminal attached as it runs, never started; a link no longer the task's refused;
 * each open, close and change of the thing open taking a new epoch; a task deleted, a link taken
 * off or a grant changed closing what was open of it.
 */
import { describe, expect, test } from 'bun:test'

import type { Effect } from '../src/api.ts'
import { Driver } from './support/driver.ts'
import { GRANT } from './support/fixtures.ts'
import { act, changed, deleted, entry, follow, gone, listed, SHOP, tasks } from './support/work.ts'

const TERMINAL = { kind: 'terminal', terminalId: 't-1' }
const FILE = { kind: 'file', path: 'src/a.rs' }
const CHAT = '6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03'

function opened() {
  const driver = new Driver().ready()
  follow(driver)
  listed(
    driver,
    [entry('a', 2, { sessionId: CHAT, resources: [FILE, TERMINAL] }), entry('b', 1)],
    3,
  )
  return driver
}

const folders = (effects: readonly Effect[]) =>
  effects.flatMap((effect) =>
    'folder' in effect && effect.kind === 'folder' ? [effect.folder] : [],
  )
const status = (driver: Driver) => tasks(driver).status

describe('a task opened', () => {
  test('makes its project the folder and starts nothing', () => {
    const driver = opened()
    const before = driver.sent().length
    const effects = act(driver, { type: 'task.open', task: 'b' })
    expect(folders(effects)).toEqual([SHOP])
    expect(driver.sent().slice(before)).toEqual([])
    expect(status(driver).opened).toEqual({ task: 'b', epoch: 1, resource: null })
    expect(folders(act(driver, { type: 'task.open', task: 'b' }))).toEqual([])
    expect(status(driver).opened?.epoch).toBe(1)
  })

  test('opens its chat as any chat, once however often', () => {
    const driver = opened()
    act(driver, { type: 'task.openChat', task: 'a' })
    act(driver, { type: 'task.openChat', task: 'a' })
    expect(driver.count('session/resume')).toBe(1)
    expect(driver.count('session/new')).toBe(0)
    expect(Object.keys(driver.replayed().open)).toEqual([CHAT])
    expect(status(driver).opened?.task).toBe('a')
    act(driver, { type: 'task.openChat', task: 'b' })
    expect(status(driver).problem).toBe('This task has no chat.')
  })

  test('attaches to its terminal as it runs, never starting one', () => {
    const driver = opened()
    const link = { kind: 'terminal', terminal: 't-1' } as const
    act(driver, { type: 'task.openResource', task: 'a', link, size: null })
    act(driver, { type: 'task.openResource', task: 'a', link, size: { cols: 100, rows: 30 } })
    // The second resize flushes once the initial attach-time resize settles.
    driver.answer('_ai.localix/terminals/resize', {})
    expect(driver.count('_ai.localix/terminals/attach')).toBe(1)
    expect(driver.count('_ai.localix/terminals/open')).toBe(0)
    expect(driver.last('_ai.localix/terminals/resize')?.params).toEqual({
      terminalId: 't-1',
      cols: 100,
      rows: 30,
    })
    expect(status(driver).opened?.resource).toEqual(link)
  })

  test('refuses a link that is not the task’s', () => {
    const driver = opened()
    const link = { kind: 'file', path: 'elsewhere.rs' } as const
    act(driver, { type: 'task.openResource', task: 'a', link, size: null })
    expect(status(driver).problem).toBe('That link is no longer part of the task.')
    expect(status(driver).opened).toBeNull()
  })

  test('takes a new epoch at each switch, change of link and close; closing stops nothing', () => {
    const driver = opened()
    act(driver, { type: 'task.openChat', task: 'a' })
    const file = { kind: 'file', path: 'src/a.rs' } as const
    act(driver, { type: 'task.openResource', task: 'a', link: file, size: null })
    const atFile = status(driver).opened?.epoch ?? 0
    act(driver, { type: 'task.open', task: 'b' })
    expect(status(driver).opened).toEqual({ task: 'b', epoch: atFile + 1, resource: null })
    act(driver, { type: 'task.close' })
    expect(status(driver).opened).toBeNull()
    expect(tasks(driver).status.opened).toBeNull()
    expect(Object.keys(driver.replayed().open)).toEqual([CHAT])
    expect(driver.count('_ai.localix/terminals/close')).toBe(0)
  })
})

describe('what was open of a task', () => {
  test('closes with the task deleted', () => {
    const driver = opened()
    act(driver, { type: 'task.open', task: 'a' })
    deleted(driver, gone('a', 3), 4)
    expect(status(driver).opened).toBeNull()
  })

  test('shuts with its link taken off, the task staying open', () => {
    const driver = opened()
    const file = { kind: 'file', path: 'src/a.rs' } as const
    act(driver, { type: 'task.openResource', task: 'a', link: file, size: null })
    changed(driver, entry('a', 3, { sessionId: CHAT, resources: [TERMINAL] }), 4)
    expect(status(driver).opened).toMatchObject({ task: 'a', resource: null })
  })

  test('closes when the grant changed', () => {
    const driver = opened()
    act(driver, { type: 'task.open', task: 'a' })
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/access/changed',
      params: { access: { device: 'local', name: 'This machine', decisions: GRANT } },
    })
    expect(status(driver).opened).toBeNull()
  })
})

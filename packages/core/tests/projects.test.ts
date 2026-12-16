/**
 * The projects, kept by localixd for every client: the list asked once it is ready and followed
 * as another client changes it, a pin and a forget sent with the daemon's answer the list that
 * stays, and the workspace's folders held open on this connection so the daemon keeps them warm:
 * a folder reported is opened, one no longer reported is closed by the root the daemon answered.
 */
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'
import { initResult } from './support/fixtures.ts'

const SHOP = {
  path: '/code/shop',
  name: 'shop',
  pinned: false,
  openedAt: '2026-12-09T10:00:00.000Z',
  repo: true,
}
const NOTES = {
  path: '/notes',
  name: 'notes',
  pinned: true,
  openedAt: '2026-12-08T17:30:00.000Z',
  repo: false,
}

const projects = (driver: Driver) => driver.replayed().projects

function workspace(driver: Driver, ...paths: string[]) {
  driver.event({
    kind: 'workspace',
    workspace: {
      folders: paths.map((path) => ({ name: path, path })),
      problems: { errors: 0, warnings: 0 },
      changes: 0,
      git: null,
      gitKnown: true,
    },
  })
}

const opened = (driver: Driver) =>
  driver
    .sent()
    .filter((message) => message.method === '_ai.localix/projects/open')
    .map((message) => message.params)
const closed = (driver: Driver) =>
  driver
    .sent()
    .filter((message) => message.method === '_ai.localix/projects/close')
    .map((message) => message.params)

describe('the projects', () => {
  test('are asked of localixd once it is ready, and shown as it answers', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/projects/list')).toBe(1)
    driver.answer('_ai.localix/projects/list', { projects: [NOTES, SHOP] })
    expect(projects(driver)).toEqual([
      { ...NOTES, openedAt: Date.parse(NOTES.openedAt) },
      { ...SHOP, openedAt: Date.parse(SHOP.openedAt) },
    ])
  })

  test('another client’s change is followed', () => {
    const driver = new Driver().ready()
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/projects/changed',
      params: { projects: [SHOP] },
    })
    expect(projects(driver).map((project) => project.path)).toEqual(['/code/shop'])
  })

  test('a pin is sent and the answer is the list that stays', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/projects/list', { projects: [SHOP] })
    driver.intent({ type: 'project.pin', path: '/code/shop', pinned: true })
    expect(driver.last('_ai.localix/projects/pin')?.params).toEqual({
      path: '/code/shop',
      pinned: true,
    })
    driver.answer('_ai.localix/projects/pin', { projects: [{ ...SHOP, pinned: true }] })
    expect(projects(driver)[0]?.pinned).toBe(true)
  })

  test('a forget shows at once, and a refused one asks the list again', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/projects/list', { projects: [NOTES, SHOP] })
    driver.intent({ type: 'project.forget', path: '/notes' })
    expect(projects(driver).map((project) => project.path)).toEqual(['/code/shop'])
    driver.fail('_ai.localix/projects/forget', -32602, 'Invalid params')
    expect(driver.count('_ai.localix/projects/list')).toBe(2)
  })
})

describe("the workspace's folders, held open", () => {
  test('are opened, and a folder gone is closed by its root', () => {
    const driver = new Driver().ready()
    workspace(driver, '/code/shop/src', '/notes')
    expect(opened(driver)).toEqual([{ path: '/code/shop/src' }, { path: '/notes' }])
    driver.line({
      jsonrpc: '2.0',
      id: driver.sent().find((m) => m.method === '_ai.localix/projects/open')?.id,
      result: { project: SHOP },
    })
    workspace(driver, '/notes')
    expect(closed(driver)).toEqual([{ path: '/code/shop' }])
    workspace(driver, '/notes')
    expect(opened(driver)).toHaveLength(2)
  })

  test('two folders in one root close it only when both are gone', () => {
    const driver = new Driver().ready()
    workspace(driver, '/code/shop/a', '/code/shop/b')
    const opens = driver.sent().filter((m) => m.method === '_ai.localix/projects/open')
    for (const each of opens) {
      driver.line({ jsonrpc: '2.0', id: each.id, result: { project: SHOP } })
    }
    workspace(driver, '/code/shop/b')
    expect(closed(driver)).toEqual([])
    workspace(driver)
    expect(closed(driver)).toEqual([{ path: '/code/shop' }])
  })

  test('a folder gone while its open was asked is closed when the answer comes', () => {
    const driver = new Driver().ready()
    workspace(driver, '/code/shop')
    workspace(driver)
    expect(closed(driver)).toEqual([])
    driver.answer('_ai.localix/projects/open', { project: SHOP })
    expect(closed(driver)).toEqual([{ path: '/code/shop' }])
  })

  test('a new link opens the folders again, since the daemon let the old link’s go', () => {
    const driver = new Driver().ready()
    workspace(driver, '/notes')
    driver.answer('_ai.localix/projects/open', { project: NOTES })
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(opened(driver)).toEqual([{ path: '/notes' }, { path: '/notes' }])
  })
})

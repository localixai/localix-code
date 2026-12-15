/**
 * The daemon's tasks as tests write them (`WorkEntry`, `WorkGone`, a cursor), and the driver's
 * steps around them: a list followed and answered, a note told, a drop and a connection again.
 */
import type { CoreIntent, TaskShelf } from '@localix-code/contracts'

import type { Driver } from './driver.ts'
import { initResult } from './fixtures.ts'

export const SHOP = '/code/shop'
export const NOTES = '/notes'

const PROJECTS: Readonly<Record<string, string>> = { [SHOP]: 'proj-shop', [NOTES]: 'proj-notes' }

export const cursor = (n: number) => `run00001:${n}`

export function entry(id: string, revision: number, more: Record<string, unknown> = {}) {
  const root = (more['root'] as string | undefined) ?? SHOP
  return {
    workId: id,
    projectId: PROJECTS[root] ?? 'proj-other',
    root,
    title: `Task ${id}`,
    revision,
    createdAt: '2026-12-12T10:00:00.000Z',
    updatedAt: `2026-12-12T10:${String(revision).padStart(2, '0')}:00.000Z`,
    column: 'backlog',
    order: 1048576,
    ...more,
  }
}

export const gone = (id: string, revision: number, root = SHOP) => ({
  workId: id,
  projectId: PROJECTS[root] ?? 'proj-other',
  root,
  revision,
})

export function follow(driver: Driver, root = SHOP, shelf: TaskShelf = 'active'): void {
  driver.intent({ type: 'tasks.follow', root, shelf })
}

/** The answer to the last list asked. */
export function listed(
  driver: Driver,
  work: readonly object[],
  at: number,
  nextPage: string | null = null,
): void {
  const asked = driver.last('_ai.localix/work/list')?.params as { root: string } | undefined
  const root = asked?.root ?? SHOP
  driver.answer('_ai.localix/work/list', {
    projectId: PROJECTS[root] ?? 'proj-other',
    work,
    cursor: cursor(at),
    doingLimit: 1,
    ...(nextPage === null ? {} : { nextPage }),
  })
}

export function changed(driver: Driver, work: object, at: number): void {
  driver.line({
    jsonrpc: '2.0',
    method: '_ai.localix/work/changed',
    params: { work, cursor: cursor(at) },
  })
}

export function deleted(driver: Driver, what: object, at: number): void {
  driver.line({
    jsonrpc: '2.0',
    method: '_ai.localix/work/deleted',
    params: { deleted: what, cursor: cursor(at) },
  })
}

/** The connection through the relay dropped, and was made again. */
export function dropAndReconnect(driver: Driver): void {
  driver.event({
    kind: 'exited',
    code: 1,
    signal: null,
    stderr: 'closed',
    ended: { kind: 'transient', retryAfter: null, chance: 0 },
  })
  driver.event({ kind: 'due' })
  driver.event({ kind: 'spawned' })
  driver.answer('initialize', initResult())
}

export const tasks = (driver: Driver) => driver.replayed().tasks
export const ids = (driver: Driver) => Object.keys(tasks(driver).byId).toSorted()
export const sentParams = (driver: Driver, method: string) =>
  driver
    .sent()
    .filter((message) => message.method === method)
    .map((message) => message.params)

export const act = (driver: Driver, intent: CoreIntent) => driver.intent(intent)

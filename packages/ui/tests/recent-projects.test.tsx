/**
 * A window with no project open (a browser, which cannot know the computer's home) is never blank:
 * its side lists the machine's recent projects as localixd orders them, pinned first, each opened
 * with one press; while they are read their rows' places wait as skeletons, and with none
 * listed, nothing stands in their place.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { ProjectRow } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import type { PageStore } from '../src/page/store.ts'
import { RecentProjects } from '../src/workspace/recent-projects.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

/** A store whose view lists `projects` and never changes: its machine answered and its lists
 *  read, unless `reading`. */
const storeOf = (projects: readonly ProjectRow[], reading = false): PageStore => {
  const connection = { ...EMPTY_STATE.connection, phase: reading ? 'starting' : 'ready' }
  const listing = reading ? 'loading' : 'complete'
  const shot = { view: { ...EMPTY_STATE, connection, listing, projects } }
  return { subscribe: () => () => undefined, snapshot: () => shot } as unknown as PageStore
}

const row = (path: string, pinned: boolean): ProjectRow => ({
  path,
  name: path.split('/').at(-1) ?? path,
  pinned,
  openedAt: 1,
  repo: true,
})

test("the machine's projects, in its order, each opened with one press", async () => {
  const opened: string[] = []
  const root = createRoot(document.body)
  const store = storeOf([row('/Users/me/work/shop', true), row('/Users/me/notes', false)])
  await act(async () => root.render(<RecentProjects store={store} open={(p) => opened.push(p)} />))
  const list = document.querySelector('[aria-label="Recent Projects"]')
  const names = Array.from(list?.querySelectorAll('.lx-row-title') ?? []).map((n) => n.textContent)
  expect(names).toEqual(['shop', 'notes'])
  // Each says the folder it is in, so two of one name are told apart.
  expect(list?.textContent).toContain('work')
  await act(async () => list?.querySelector('button')?.click())
  expect(opened).toEqual(['/Users/me/work/shop'])
  await act(async () => root.unmount())
})

test('with no project listed, nothing stands in their place', async () => {
  const root = createRoot(document.body)
  await act(async () => root.render(<RecentProjects store={storeOf([])} open={() => undefined} />))
  expect(document.body.textContent).toBe('')
  await act(async () => root.unmount())
})

test('while the machine’s lists are read, the group’s rows wait at their places', async () => {
  const root = createRoot(document.body)
  await act(async () =>
    root.render(<RecentProjects store={storeOf([], true)} open={() => undefined} />),
  )
  expect(document.body.querySelector('[aria-busy="true"] .lx-skeleton-rows')).not.toBeNull()
  await act(async () => root.unmount())
})

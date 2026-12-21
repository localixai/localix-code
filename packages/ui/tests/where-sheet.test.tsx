/**
 * The sheet of where the person works (`where-sheet.tsx`): opened, the computers are tabs over the
 * computer in use's page, its projects under Open Folder. Another computer's tab shows that
 * computer's own projects from the host (`browse`) without turning the window to it, and a project
 * opened there is opened on it; one out of reach says so, and its gear is the only way to its
 * Settings. Open Folder opens the folders as the sheet's next page with Back: a folder of the tree
 * pressed opens in place and is chosen, and Open <folder> at its foot opens it and shuts the
 * sheet; a file is shown, never chosen; Back finds the projects as they were. The gear opens the
 * computer shown's own page and + the host's ways to add one, each as the sheet's next page with
 * Back, never leaving the sheet for Settings.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ProjectRow, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { FolderState } from '../src/files/tree-rows.ts'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { CloseDrawer } from '../src/workspace/crumbs-face.ts'
import type { CrumbsProps, CrumbWork, FolderWay } from '../src/workspace/crumbs-props.ts'
import { closeWhere, openWhere, whereShown } from '../src/workspace/where.ts'
import { WhereSheet } from '../src/workspace/where-sheet.tsx'
import { openPage } from './support/page.ts'
import { until } from './support/until.ts'

const page = openPage()
// A frame is drawn at once: the store tells its readers on the next one.
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => (run(), 0),
  cancelAnimationFrame: () => undefined,
})
// The sheet rises and falls with no animation to cancel between the tests.
MotionGlobalConfig.skipAnimations = true
afterAll(async () => {
  await page.happyDOM.close()
})

let root: Root | null = null
let node: HTMLElement | null = null
afterEach(async () => {
  await act(async () => closeWhere())
  await act(async () => root?.unmount())
  node?.remove()
  document.body.innerHTML = ''
})

const project = (path: string): ProjectRow => ({
  path,
  name: path.split('/').at(-1) ?? path,
  pinned: false,
  openedAt: 1,
  repo: true,
})

/** A store whose computer answers, with its projects and its home. */
function storeOf(projects: readonly ProjectRow[], home: string | null) {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const system = home === null ? null : { ...SYSTEM, home }
  const state: ViewState = {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready' },
    projects,
    system,
  }
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state }] })
  return store
}

const SYSTEM = {
  name: 'Mac',
  hostname: 'mac',
  os: 'darwin',
  osName: null,
  arch: 'arm64',
  cpus: 8,
  memory: 1,
  home: '/Users/me',
}

/** The folders under `/Users/me` as a tree lists them. */
const TREE: Readonly<Record<string, FolderState>> = {
  '/Users/me': {
    entries: [
      { name: 'work', kind: 'dir' },
      { name: 'notes.md', kind: 'file' },
    ],
    truncated: false,
    failed: false,
  },
  '/Users/me/work': { entries: [{ name: 'shop', kind: 'dir' }], truncated: false, failed: false },
  '/Users/me/work/shop': { entries: [], truncated: false, failed: false },
}

const way: FolderWay = {
  start: '/',
  read: async () => [],
  list: async (path) => TREE[path] ?? { entries: [], truncated: false, failed: true },
  steps: () => [],
  name: (path) => path.split('/').pop() ?? path,
}

const SERVERS = [
  { id: 'm1', name: 'RSARYEV', detail: 'rsaryev.local' },
  { id: 'm2', name: "okak's MacBook Pro", detail: 'okak.local' },
]

/** The window's host: the tree asks it its flags, and posts nothing here. */
const HOST = { post: () => undefined } as unknown as UiHost

/** The sheet beside a drawer, opened, with what it did. */
async function draw(work: CrumbWork, more: Partial<CrumbsProps> = {}, machines?: MachinesSlot) {
  const done = { picked: [] as string[], drawerClosed: 0 }
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => {
    root?.render(
      <HostProvider value={HOST}>
        <SlotsProvider value={machines ? { machines } : {}}>
          <CloseDrawer.Provider
            value={() => {
              done.drawerClosed += 1
            }}
          >
            <WhereSheet
              servers={SERVERS}
              server="m1"
              pickServer={(id: string) => done.picked.push(id)}
              work={work}
              {...more}
            />
          </CloseDrawer.Provider>
        </SlotsProvider>
      </HostProvider>,
    )
  })
  await act(async () => openWhere())
  return done
}

const press = async (button: Element | null | undefined) => {
  expect(button).toBeTruthy()
  await act(async () => (button as HTMLElement | null | undefined)?.click())
}
const tab = (name: string) =>
  [...document.querySelectorAll('[role="tab"]')].find((each) => each.textContent === name)
const panel = (name: string) => {
  const id = tab(name)?.getAttribute('aria-controls') ?? ''
  return document.getElementById(id)
}
const row = (within: Element | null, name: string) =>
  [...(within?.querySelectorAll<HTMLButtonElement>('.lx-places-row') ?? [])].find(
    (each) => each.querySelector('.lx-places-name')?.textContent === name,
  )
const item = (within: Element | null, name: string) =>
  [...(within?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].find((each) =>
    each.textContent?.includes(name),
  )
/** The sheet's page on top, the one in reach. */
const top = () => document.querySelector('.lx-sheet-stack-page:not([inert]):last-child')
/** The page Open Folder opens over the computer's. */
const foldersPage = () => document.querySelector('.lx-sheet-stack-page[aria-label="Open Folder"]')
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.getAttribute('aria-label') === label || each.textContent?.trim() === label,
  )

test('the computers are tabs; the one in use shows its projects, the window never turns', async () => {
  const here = storeOf([project('/Users/me/app')], '/Users/me')
  const there = storeOf([project('/home/r/api')], '/home/r')
  const opened: string[] = []
  const done = await draw(
    { store: here, folder: '/Users/me/app', openProject: () => undefined, folders: way },
    {
      browse: (id) =>
        id === 'm2'
          ? { store: there, folder: '', openProject: (path) => opened.push(path), folders: way }
          : null,
    },
  )
  const tabs = [...document.querySelectorAll('[role="tab"]')]
  expect(tabs.map((each) => each.textContent)).toEqual(['RSARYEV', "okak's MacBook Pro"])
  expect(tab('RSARYEV')?.getAttribute('aria-selected')).toBe('true')
  expect(row(panel('RSARYEV'), 'app')).toBeTruthy()
  // Another computer's tab shows its own projects; the window stays where it is.
  await press(tab("okak's MacBook Pro"))
  await until(() => row(panel("okak's MacBook Pro"), 'api') !== undefined)
  expect(done.picked).toEqual([])
  expect(whereShown()).toBe(true)
  // A project there is opened there, and the sheet shuts.
  await press(row(panel("okak's MacBook Pro"), 'api'))
  await until(() => opened.length > 0)
  expect(opened).toEqual(['/home/r/api'])
  expect(whereShown()).toBe(false)
})

test('Open Folder opens the folders as the next page; a folder chosen opens; Back returns', async () => {
  const opened: string[] = []
  const store = storeOf([project('/Users/me/app')], '/Users/me')
  await draw({ store, folder: '', openProject: (path) => opened.push(path), folders: way })
  await press(row(panel('RSARYEV'), 'Open Folder'))
  await until(() => item(foldersPage(), 'work') !== undefined)
  // The projects' page under it is out of reach while the folders stand over it.
  expect(document.querySelector('.lx-sheet-stack-page[inert]')).toBeTruthy()
  expect(button('Choose a Folder')?.disabled).toBe(true)
  await press(item(foldersPage(), 'notes.md'))
  expect(button('Choose a Folder')?.disabled).toBe(true)
  // Back: the projects again, the computer's tab still chosen.
  await press(button('Back'))
  await until(() => document.querySelector('.lx-sheet-stack-page[inert]') === null)
  expect(tab('RSARYEV')?.getAttribute('aria-selected')).toBe('true')
  expect(row(panel('RSARYEV'), 'app')).toBeTruthy()
  await press(row(panel('RSARYEV'), 'Open Folder'))
  await until(() => item(foldersPage(), 'work') !== undefined)
  await press(item(foldersPage(), 'work'))
  await until(() => item(foldersPage(), 'shop') !== undefined)
  expect(button('Open work')).toBeTruthy()
  await press(item(foldersPage(), 'shop'))
  await press(button('Open shop'))
  await until(() => opened.length > 0)
  expect(opened).toEqual(['/Users/me/work/shop'])
  expect(whereShown()).toBe(false)
})

test('a host that holds one computer at a time offers to use the other', async () => {
  const store = storeOf([], '/Users/me')
  const done = await draw({ store, folder: '', openProject: () => undefined, folders: way })
  await press(tab("okak's MacBook Pro"))
  await press(row(panel("okak's MacBook Pro"), "Use okak's MacBook Pro"))
  await until(() => done.picked.length > 0)
  expect(done.picked).toEqual(['m2'])
})

test('the gear and + open their pages in the sheet, with Back to the computers', async () => {
  const store = storeOf([project('/Users/me/app')], '/Users/me')
  const machines: MachinesSlot = {
    list: SERVERS.map((each) => ({ ...each, way: 'relay' as const })),
    current: 'm1',
    pick: () => undefined,
    adding: <p className="adding">The two places</p>,
  }
  await draw({ store, folder: '', openProject: () => undefined, folders: way }, {}, machines)
  await press(button('Manage RSARYEV'))
  await until(() => top()?.getAttribute('aria-label') === 'RSARYEV')
  expect(whereShown()).toBe(true)
  expect(top()?.querySelector('.lx-sheet-name')?.textContent).toBe('RSARYEV')
  // The page's own head gives way to the sheet's: one name, one Back.
  expect(top()?.querySelector('.lx-dpage-head')).toBeNull()
  expect(top()?.querySelectorAll('[aria-label="Back"]').length).toBe(1)
  await press(button('Back'))
  await until(() => document.querySelector('.lx-sheet-stack-page[inert]') === null)
  expect(row(panel('RSARYEV'), 'app')).toBeTruthy()
  await press(button('Add Computer'))
  await until(() => document.querySelector('.adding') !== null)
  expect(top()?.getAttribute('aria-label')).toBe('Add Computer')
  expect(whereShown()).toBe(true)
})

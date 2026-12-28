/**
 * A session is listed in one project, its own: the deepest of the machine's projects that holds
 * its folder. A project opened inside another (a repository in a folder of repositories, a folder
 * in the person's home) keeps its sessions to itself, in the side's list, a phone drawer's, the
 * crumbs' menu, the palette and the app icon's menu alike.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { ProjectRow, SessionId, SessionRow, ViewState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { STILL } from '../src/files/project-moves.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import type { PageStore } from '../src/page/store.ts'
import { Crumbs } from '../src/workspace/crumbs.tsx'
import type { Terminals } from '../src/workspace/front.ts'
import { DrawerChats } from '../src/workspace/phone-drawer-lists.tsx'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { recentChats } from '../src/workspace/recent-chats.ts'
import { Side } from '../src/workspace/side.tsx'
import { WorkspacePalette } from '../src/workspace/workspace-palette.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const frame = globalThis.requestAnimationFrame
const cancelFrame = globalThis.cancelAnimationFrame
globalThis.requestAnimationFrame = (run: FrameRequestCallback) =>
  setTimeout(() => run(0), 0) as unknown as number
globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id)
afterAll(() => {
  globalThis.requestAnimationFrame = frame
  globalThis.cancelAnimationFrame = cancelFrame
  page.close()
})

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

function sid(raw: string): SessionId {
  const id = sessionId(raw)
  if (id === null) throw new Error(`no id ${raw}`)
  return id
}

const project = (path: string): ProjectRow => ({
  path,
  name: path.split('/').at(-1) ?? path,
  pinned: false,
  openedAt: 1,
  repo: true,
})

const chat = (id: string, title: string, cwd: string): SessionRow => ({
  id: sid(id),
  title,
  cwd,
  harness: null,
  turn: 'idle',
  updatedAt: Date.now(),
  orderAt: Date.now(),
  createdAt: null,
})

const OUTER = '/w/work'
const INNER = '/w/work/shop'
const TITLES = ['Outer chat', 'Notes chat', 'Inner chat', 'Beside chat']
const SESSIONS = [
  chat('a', 'Outer chat', OUTER),
  // A folder no project of its own is opened at is the outer project's.
  chat('b', 'Notes chat', '/w/work/notes'),
  chat('c', 'Inner chat', '/w/work/shop/src'),
  chat('d', 'Beside chat', '/w/work-old'),
]

const stateOn = (folder: string): ViewState => ({
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'ready' },
  listing: 'complete',
  sessions: SESSIONS,
  projects: [project('/w/work-old'), project(INNER), project(OUTER)],
  workspace: {
    ...EMPTY_STATE.workspace,
    folders: folder === '' ? [] : [{ path: folder, name: folder.split('/').at(-1) ?? folder }],
  },
})

function storeOn(folder: string): PageStore {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: stateOn(folder) }] })
  return store
}

const nothing = () => undefined

/** A host's port that answers nothing: only the sessions are read here. */
const idle = (): unknown =>
  new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
const readers = idle() as WorkspaceReaders

/** The sessions named on the page once `view` is drawn over `store`. */
async function named(store: PageStore, view: ReactNode, press?: string): Promise<string[]> {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<HostProvider value={store.host}>{view}</HostProvider>))
  if (press !== undefined) {
    const steps = [...node.querySelectorAll<HTMLElement>(press)]
    await act(async () => steps.at(-1)?.click())
  }
  const words = document.body.textContent ?? ''
  return TITLES.filter((title) => words.includes(title))
}

const PLACES: Readonly<Record<string, (folder: string) => Promise<string[]>>> = {
  'the side': (folder) => {
    const store = storeOn(folder)
    return named(
      store,
      <Side
        store={store}
        readers={readers}
        folder={folder}
        view="sessions"
        setView={nothing}
        openFile={nothing}
        openDiff={nothing}
        chosen={null}
        changed={STILL}
        fold={nothing}
        account={false}
        sessionSearch={{ current: null }}
        renamed={nothing}
        devices={{ front: null, open: nothing, beside: null }}
        newSession={nothing}
      />,
    )
  },
  'the drawer': (folder) => {
    const store = storeOn(folder)
    return named(
      store,
      <DrawerChats store={store} folder={folder} query="" close={nothing} newSession={nothing} />,
    )
  },
  'the crumbs': (folder) => {
    const store = storeOn(folder)
    const work = { store, folder, openProject: nothing }
    return named(
      store,
      <Crumbs servers={[]} server="" pickServer={nothing} work={work} />,
      'button.lx-bar-step',
    )
  },
  'the palette': (folder) => {
    const store = storeOn(folder)
    const find = {
      open: true,
      scope: 'All',
      set: nothing,
      finder: { current: document.body },
    } as const
    return named(
      store,
      <WorkspacePalette
        find={find}
        store={store}
        folder={folder}
        readers={readers}
        openFile={nothing}
        showSide={nothing}
        terminal={idle() as Terminals}
        openProject={null}
        reopen={nothing}
      />,
    )
  },
}

for (const [place, listed] of Object.entries(PLACES)) {
  test(`${place} lists a project's own sessions, none of a project inside it`, async () => {
    expect(await listed(OUTER)).toEqual(['Outer chat', 'Notes chat'])
    await act(async () => root?.unmount())
    document.body.innerHTML = ''
    expect(await listed(INNER)).toEqual(['Inner chat'])
  })
}

test("the app icon's menu offers the project's own sessions alone", () => {
  const titles = (folder: string) => recentChats(stateOn(folder)).map((each) => each.title)
  expect(titles(OUTER).toSorted()).toEqual(['Notes chat', 'Outer chat'])
  expect(titles(INNER)).toEqual(['Inner chat'])
  // A window on both folders at once offers each session once.
  const both = [OUTER, INNER].flatMap((folder) => stateOn(folder).workspace.folders)
  const state = { ...stateOn(OUTER), projects: [] }
  const chats = recentChats({ ...state, workspace: { ...state.workspace, folders: both } })
  expect(chats.map((each) => each.title).toSorted()).toEqual([
    'Inner chat',
    'Notes chat',
    'Outer chat',
  ])
})

test('with no project open the side lists the sessions of every project', async () => {
  expect(await PLACES['the side']?.('')).toEqual(TITLES)
})

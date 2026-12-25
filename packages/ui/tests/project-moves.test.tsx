/**
 * What the window reads again as a project changes: the folders a change names and what is open
 * below them, a closed one once it is opened, and nothing at all for a chat of another project.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { SessionRow, TurnState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { FileTree } from '../src/files/file-tree.tsx'
import type { ProjectMoves } from '../src/files/project-moves.ts'
import { moved, STILL } from '../src/files/project-moves.ts'
import type { FolderState } from '../src/files/tree-rows.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { Workspace } from '../src/workspace/index.ts'
import type { ProjectChange, WorkspaceReaders } from '../src/workspace/index.ts'
import { openPage } from './support/page.ts'
import { until } from './support/until.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
const real = {
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  matchMedia: globalThis.matchMedia,
}
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  matchMedia: page.matchMedia.bind(page),
})
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})
afterAll(() => {
  Object.assign(globalThis, real)
  page.close()
})

const nothing = () => undefined
const never = () => new Promise<never>(nothing)
const unchanged = async () => []

const chat = (raw: string, cwd: string, turn: TurnState): SessionRow => {
  const id = sessionId(raw)
  if (id === null) throw new Error(`no id ${raw}`)
  const times = { updatedAt: 1, orderAt: 1, createdAt: null }
  return { id, title: raw, cwd, harness: null, turn, ...times }
}

const DIRS: Readonly<Record<string, readonly string[]>> = {
  '': ['a', 'b'],
  a: ['deep', 'side'],
  'a/deep': ['x', 'y'],
  b: ['x', 'y'],
}

/** The window over a project with its Files in front, and every folder it asked for. */
async function files() {
  const asked: string[] = []
  let tell: (change: ProjectChange) => void = nothing
  const port = new Proxy({}, { get: (_, key) => (key === 'root' ? '/w/shop' : never) })
  const readers = {
    list: async (dir: string): Promise<FolderState> => {
      asked.push(dir)
      const entries = (DIRS[dir] ?? []).map((name) => ({ name, kind: 'dir' }))
      return { entries, truncated: false, failed: false }
    },
    changes: unchanged,
    git: port,
    files: port,
    watch: (listener: typeof tell) => {
      tell = listener
      return nothing
    },
    status: never,
    diff: never,
  } as unknown as WorkspaceReaders
  const docs = createDocsStore({ getItem: () => null, setItem: nothing }, 'docs', nothing)
  const store = createPageStore({ post: nothing, saved: null, save: nothing })
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={store.host}>
        <Workspace store={store} readers={readers} folder="/w/shop" docs={docs} />
      </HostProvider>,
    ),
  )
  const row = (path: string) => node.querySelector<HTMLElement>(`[data-tree-path="${path}"]`)
  const click = (path: string) => () => row(path)?.click()
  const press = (path: string) => act(async () => click(path)())
  await act(async () => node.querySelector<HTMLElement>('[aria-label^="Files"]')?.click())
  await until(() => row('a') !== null, 'the tree')
  /** The folders asked for while `how` went on. */
  const during = async (how: () => void) => {
    const from = asked.length
    await act(async () => how())
    // The store tells the page on its next frame, asked for before this one.
    await act(async () => new Promise<void>((done) => requestAnimationFrame(() => done())))
    return asked.slice(from)
  }
  const chats = (...rows: SessionRow[]) =>
    store.receive({ type: 'ops', ops: [{ op: 'sessions', rows, listing: 'complete' }] })
  return {
    press,
    click,
    during,
    chats,
    tell: (...changes: ProjectChange[]) => changes.forEach(tell),
  }
}

const named = (...dirs: string[]): ProjectChange => ({ dirs, git: false })

test('a change reads again the folder it names, and what is open below it', async () => {
  const { press, during, tell } = await files()
  await press('b')
  await press('a')
  await press('a/deep')
  expect(await during(() => tell(named('b')))).toEqual(['b'])
  expect(await during(() => tell(named('a')))).toEqual(['a', 'a/deep'])
  // Two changes drawn as one: both are read. One that touched Git alone reads no folder.
  expect(await during(() => tell(named('b'), named('a/deep')))).toEqual(['b', 'a/deep'])
  expect(await during(() => tell({ dirs: [], git: true }))).toEqual([])
  expect((await during(() => tell({ dirs: null, git: true }))).toSorted()).toEqual([
    '',
    'a',
    'a/deep',
    'b',
  ])
})

test('a closed folder is read again only once it is opened', async () => {
  const { press, click, during, tell } = await files()
  await press('b')
  await press('b')
  expect(await during(() => tell(named('b')))).toEqual([])
  expect(await during(click('b'))).toEqual(['b'])
  await press('b')
  expect(await during(click('b'))).toEqual([])
})

test('a remembered open folder moved before its first answer is read again', async () => {
  const asked: string[] = []
  const list = async (dir: string): Promise<FolderState> => {
    asked.push(dir)
    const entries = (DIRS[dir] ?? []).map((name) => ({ name, kind: 'dir' }))
    return { entries, truncated: false, failed: false }
  }
  const { host } = createPageStore({ post: nothing, saved: null, save: nothing })
  const node = document.body.appendChild(document.createElement('div'))
  const draw = (read: typeof list, changed: ProjectMoves) =>
    act(async () =>
      root?.render(
        <HostProvider value={host}>
          <FileTree
            list={read}
            changes={unchanged}
            pick={nothing}
            memory="shop"
            changed={changed}
          />
        </HostProvider>,
      ),
    )
  root = createRoot(node)
  await draw(list, STILL)
  await act(async () => node.querySelector<HTMLElement>('[data-tree-path="a"]')?.click())
  await act(async () => root?.unmount())
  root = createRoot(node)
  asked.length = 0
  // The link is slow: nothing has answered as the change is told.
  const slow = (dir: string) => (asked.push(dir), never())
  await draw(slow, STILL)
  await draw(slow, moved(STILL, named('a')))
  expect(asked).toEqual(['', 'a', 'a'])
})

test('a chat of another project moves nothing here; one of this project does as its turn ends', async () => {
  const { during, chats } = await files()
  const other = (turn: TurnState) => () => chats(chat('s2', '/w/else', turn))
  for (const turn of ['running', 'waiting', 'running', 'idle'] as const)
    expect(await during(other(turn))).toEqual([])
  const own = (turn: TurnState) => () => chats(chat('s1', '/w/shop/lib', turn))
  expect(await during(own('running'))).toEqual([])
  expect(await during(own('waiting'))).toEqual([])
  expect(await during(own('idle'))).toEqual([''])
})

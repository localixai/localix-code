/**
 * The Files tree under a person's hands: the arrows, Home and End reach every row, opening and
 * closing folders on the way, and keep their place as a folder's rows come; a name written in its
 * row stands where the name stood, at any depth; and each project's tree is its own.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { FilesPort } from '../src/files/files-port.ts'
import { FileTree } from '../src/files/file-tree.tsx'
import { STILL } from '../src/files/project-moves.ts'
import type { FolderState } from '../src/files/tree-rows.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { createWorkspaceAsks, useWorkspaceAsks } from '../src/workspace/asks.ts'
import { SidePages } from '../src/workspace/side.tsx'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { openPage } from './support/page.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
})
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const nothing = (): void => undefined
const refused = async (): Promise<null> => null

/** A project's folders: each path that ends in a slash is a folder, the rest files. */
function folders(paths: readonly string[]) {
  const asked: string[] = []
  const list = async (dir: string): Promise<FolderState> => {
    asked.push(dir)
    const under = dir === '' ? '' : `${dir}/`
    if (dir !== '' && !paths.includes(under)) throw new Error(`no folder ${dir}`)
    const entries = paths
      .filter((path) => path !== under && path.startsWith(under))
      .map((path) => path.slice(under.length))
      .filter((rest) => /^[^/]+\/?$/.test(rest))
      .map((rest) => ({ name: rest.replace('/', ''), kind: rest.endsWith('/') ? 'dir' : 'file' }))
    return { entries, truncated: false, failed: false }
  }
  return { list, asked }
}

const port = (at: string): FilesPort => ({
  root: at,
  open: async () => ({ gone: true }),
  save: async () => ({ why: 'no' }),
  create: refused,
  rename: refused,
  remove: refused,
  search: async () => ({ matches: [], more: false }),
})

function place() {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  return node
}

const rowOf = (path: string): HTMLElement => {
  const row = document.querySelector<HTMLElement>(`[data-tree-path="${path}"]`)
  if (row === null) throw new Error(`no row ${path}`)
  return row
}

/** The keyboard put on the row of `path`. */
const stand = (path: string) => act(async () => rowOf(path).focus())

/** Every row's path, top to bottom. */
const paths = (): (string | undefined)[] =>
  [...document.querySelectorAll<HTMLElement>('[data-tree-path]')].map(
    (row) => row.dataset['treePath'],
  )

/** The row the keyboard is on. */
const here = (): string | undefined =>
  (document.activeElement as HTMLElement | null)?.dataset['treePath']

async function press(...keys: string[]) {
  for (const key of keys) {
    await act(async () => {
      const event = new page.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      document.activeElement?.dispatchEvent(event as unknown as Event)
    })
  }
}

async function tree(all: readonly string[], picked: string[] = []) {
  const { list } = folders(all)
  const node = place()
  const manage = { files: port('/work/app'), copy: nothing, renamed: nothing }
  const { host } = createPageStore({ post: nothing, saved: null, save: nothing })
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <FileTree
          list={list}
          changes={async () => []}
          pick={(path) => void picked.push(path)}
          manage={manage}
        />
      </HostProvider>,
    ),
  )
  return node
}

test('the arrows, Home and End reach every row, and open and close the folders', async () => {
  const picked: string[] = []
  await tree(['src/', 'src/a.ts', 'src/b.ts', 'notes.txt', 'z.txt'], picked)
  expect(rowOf('src').tabIndex).toBe(0)
  await stand('src')
  await press('ArrowDown', 'ArrowDown')
  expect(here()).toBe('z.txt')
  await press('ArrowDown')
  expect(here()).toBe('z.txt')
  // The row the keyboard left is the one Tab comes back to.
  expect([rowOf('z.txt').tabIndex, rowOf('src').tabIndex]).toEqual([0, -1])
  await press('Home')
  expect(here()).toBe('src')
  await press('ArrowRight')
  expect(paths()).toEqual(['src', 'src/a.ts', 'src/b.ts', 'notes.txt', 'z.txt'])
  await press('ArrowRight', 'ArrowDown')
  expect(here()).toBe('src/b.ts')
  await press('Enter')
  expect(picked).toEqual(['src/b.ts'])
  await press('ArrowLeft')
  expect(here()).toBe('src')
  await press('ArrowLeft')
  expect(paths()).toEqual(['src', 'notes.txt', 'z.txt'])
  await press('End', 'ArrowUp')
  expect(here()).toBe('notes.txt')
})

test('F2 names the entry the keyboard is on', async () => {
  const node = await tree(['a.txt', 'b.txt'])
  await stand('a.txt')
  await press('ArrowDown', 'F2')
  expect(node.querySelector('input')?.getAttribute('aria-label')).toBe('New name of b.txt')
})

test('the keyboard keeps its place as a folder of one folder becomes one row with it', async () => {
  await tree(['app/', 'app/src/', 'app/src/a.ts', 'z.txt'])
  await stand('app')
  await press('ArrowRight')
  expect(paths()).toEqual(['app/src', 'z.txt'])
  expect(here()).toBe('app/src')
  await press('ArrowRight', 'ArrowDown')
  expect(here()).toBe('app/src/a.ts')
})

test('Return on an entry’s … is its menu’s, not the entry’s', async () => {
  const picked: string[] = []
  await tree(['a.txt'], picked)
  await act(async () => rowOf('a.txt').querySelector<HTMLElement>('[data-entry-menu]')?.focus())
  const event = new page.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  await act(async () => void document.activeElement?.dispatchEvent(event as unknown as Event))
  expect(picked).toEqual([])
  // Not taken by the row: a browser then presses the button.
  expect(event.defaultPrevented).toBe(false)
})

const DEEP = ['1', '2', '3', '4', '5', '6', '7', '8']

/** Where the picture beside an entry's name starts: past the chevron, which only a folder has. */
const start = (row: HTMLElement) =>
  Number.parseFloat(row.style.paddingLeft) + (row.querySelector('.lx-tree-turn') ? 18 : 0)

test('a name being written stands where the name stood, however deep', async () => {
  const all = ['top.txt', 'top/']
  // A file beside each folder, so no two of them are drawn as one row.
  DEEP.reduce((at, name) => {
    all.push(`${at}${name}/`, `${at}${name}.txt`)
    return `${at}${name}/`
  }, 'top/')
  const node = await tree(all)
  for (const at of ['top', ...DEEP.map((_, i) => `top/${DEEP.slice(0, i + 1).join('/')}`)])
    await act(async () => rowOf(at).click())
  const file = `top/${DEEP.slice(0, 7).join('/')}/8.txt`
  for (const path of [file, 'top/1', 'top.txt', `top/${DEEP.join('/')}`]) {
    const was = start(rowOf(path))
    await stand(path)
    await press('F2')
    const field = node.querySelector<HTMLElement>('input')?.parentElement
    if (!field) throw new Error('no field')
    expect([path, start(field)]).toEqual([path, was])
    await press('Escape')
  }
})

/** The side's `view` of the project at `folder`, as the window draws it. */
function SideView(props: {
  readonly view: 'files' | 'git'
  readonly folder: string
  readonly readers: WorkspaceReaders
}) {
  const store = createPageStore({ post: nothing, saved: null, save: nothing })
  const pages = SidePages({
    store,
    ...props,
    openFile: nothing,
    openDiff: nothing,
    chosen: null,
    changed: STILL,
    account: false,
    renamed: nothing,
    newSession: nothing,
  })
  return <HostProvider value={store.host}>{pages[props.view]}</HostProvider>
}

/** The project at `at` with the folders and files of `all`, and the folders asked of it. */
function holding(at: string, all: readonly string[]) {
  const { list, asked } = folders(all)
  const readers = { list, changes: async () => [], files: port(at), git: {} }
  return { asked, readers: readers as unknown as WorkspaceReaders }
}

test('a window that turns to another project shows its own folders, and each keeps its own open', async () => {
  // Two folders of one name, as every checkout of a project has.
  const one = holding('/work/one/app', [
    'src/',
    'src/a.ts',
    'src/b.ts',
    'lib/',
    'lib/x.ts',
    'lib/y.ts',
  ])
  const two = holding('/work/two/app', [
    'src/',
    'src/c.ts',
    'src/d.ts',
    'docs/',
    'docs/e.md',
    'docs/f.md',
  ])
  place()
  const turn = (to: typeof one) =>
    act(async () =>
      root?.render(<SideView view="files" folder={to.readers.files.root} readers={to.readers} />),
    )
  await turn(one)
  await act(async () => rowOf('src').click())
  await act(async () => rowOf('lib').click())
  expect(paths()).toEqual(['src', 'src/a.ts', 'src/b.ts', 'lib', 'lib/x.ts', 'lib/y.ts'])
  await turn(two)
  expect(paths()).toEqual(['src', 'docs'])
  expect(two.asked.filter((dir) => dir !== '')).toEqual([])
  await act(async () => rowOf('docs').click())
  await turn(one)
  expect(paths()).toEqual(['src', 'src/a.ts', 'src/b.ts', 'lib', 'lib/x.ts', 'lib/y.ts'])
  await turn(two)
  expect(paths()).toEqual(['src', 'docs', 'docs/e.md', 'docs/f.md'])
})

/** The project at `at` whose Git answers with `read`. */
const reading = (at: string, read: (seq: number) => Promise<unknown>) =>
  ({ git: { read, run: refused }, files: port(at) }) as unknown as WorkspaceReaders

test('Git of the first project is not shown, nor acted on, before the second’s answers', async () => {
  const change = { path: 'secret.ts', from: null, status: 'M', picture: null, added: 1, removed: 0 }
  const state = {
    repo: 'ok',
    branch: 'one',
    detached: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    operation: null,
    lastCommit: null,
    branches: [],
    conflicts: [],
    staged: [],
    changes: [change],
    more: 0,
    busy: null,
    error: null,
  }
  const one = reading('/work/one', async (seq) => ({ ...state, seq }))
  const two = reading('/work/two', () => new Promise(() => undefined))
  const node = place()
  await act(async () => root?.render(<SideView view="git" folder="/work/one" readers={one} />))
  expect(node.textContent).toContain('secret.ts')
  await act(async () => root?.render(<SideView view="git" folder="/work/two" readers={two} />))
  expect(node.textContent).not.toContain('secret.ts')
  expect(node.querySelectorAll('[aria-busy="true"]').length).toBe(1)
})

test('what the chat asked to show in one project is not looked for in another', async () => {
  const asks = createWorkspaceAsks()
  const heard: (string | undefined)[] = []
  function Asked(props: { readonly root: string }) {
    const files = port(props.root)
    const hands = { open: nothing, tabAt: () => null, showSide: nothing, root: props.root, files }
    const shows = useWorkspaceAsks(asks, hands)
    heard.push(shows.revealed?.path)
    return null
  }
  place()
  await act(async () => root?.render(<Asked root="/work/one/app" />))
  await act(async () => asks.ask({ kind: 'reveal', path: 'src/a.ts' }))
  expect(heard.at(-1)).toBe('src/a.ts')
  await act(async () => root?.render(<Asked root="/work/two/app" />))
  expect(heard.at(-1)).toBeUndefined()
})

/**
 * A window that turns to another project with a file of the same path open (README.md, as every
 * project has): nothing of the first project's file is in the second's, neither its undo history,
 * nor how it was shown, its picture or its diff, nor the lines or the text asked of it, whichever
 * computer the second is on.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { EditorView } from '@codemirror/view'
import type { DiffFile } from '@localix-code/contracts'
import { draftOf, draftsOf } from '../src/editor/drafts.ts'
import { FileEditor } from '../src/editor/file-editor.tsx'
import type { Bytes, FilesPort } from '../src/files/files-port.ts'
import { MediaView } from '../src/files/media-view.tsx'
import type { TreeHands } from '../src/files/tree-manage.tsx'
import { useTreeHands } from '../src/files/tree-manage.tsx'
import { createWorkspaceAsks, useWorkspaceAsks } from '../src/workspace/asks.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { docsWindow } from '../src/workspace/docs-window.ts'
import { DiffDoc } from '../src/workspace/doc-view.tsx'
import type { GitStatusView, WorkspaceReaders } from '../src/workspace/readers.ts'
import { useGitStatus } from '../src/workspace/readers.ts'
import { openPage } from './support/page.ts'
import { until } from './support/until.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (id) => page.cancelAnimationFrame(id as never)
const realMatch = globalThis.matchMedia
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia
afterAll(() => {
  globalThis.matchMedia = realMatch
  page.close()
})

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const refused = async (): Promise<null> => null

/** A project at `at` whose every file holds `text`; what is saved is written to `disk`. */
function project(at: string, text: string, disk: string[] = [], bytes?: () => Promise<Bytes>) {
  const port: FilesPort = {
    root: at,
    open: async () => ({ text, hash: `hash of ${text}` }),
    save: async (_path, next) => (disk.push(next), { hash: `hash of ${next}` }),
    create: refused,
    rename: refused,
    remove: refused,
    search: async () => ({ matches: [], more: false }),
    ...(bytes ? { bytes } : {}),
  }
  return port
}

/** One place of the window: what it draws is replaced where it stands, as a project's turn does. */
function place() {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  return { node, show: (what: ReactNode) => act(async () => root?.render(what)) }
}

const editor = (files: FilesPort, path: string) => (
  <FileEditor files={files} path={path} changed={0} />
)

/** The editor's own text field; it must be drawn. */
function field(node: HTMLElement): HTMLElement {
  const found = node.querySelector<HTMLElement>('.cm-content')
  if (found === null) throw new Error('no editor')
  return found
}

/** The keys as a person presses them in the editor: with ⌘ and with Ctrl, since the editor takes
 *  the one of the system it was loaded on and does nothing for the other. */
const chord = (node: HTMLElement, key: string) =>
  act(async () => {
    for (const held of [{ metaKey: true }, { ctrlKey: true }]) {
      const press = { key, ...held, bubbles: true, cancelable: true }
      field(node).dispatchEvent(new page.KeyboardEvent('keydown', press) as unknown as Event)
    }
  })

/** What a person types at the end of the text. */
const typed = (node: HTMLElement, words: string) =>
  act(async () => {
    const view = EditorView.findFromDOM(field(node))
    if (view === null) throw new Error('no editor')
    view.dispatch({ changes: { from: view.state.doc.length, insert: words } })
  })

const textOf = (files: FilesPort, path: string) => draftOf(draftsOf(files).get(path))?.text

test('undo in a file never brings the text of another project’s file of the same name', async () => {
  const disk: string[] = []
  const first = project('/work/one', 'the first project')
  const second = project('/work/two', 'the second project', disk)
  const { node, show } = place()
  await show(editor(first, 'notes.txt'))
  await until(() => node.querySelector('.cm-content') !== null, 'the first editor')
  expect(field(node).textContent).toBe('the first project')
  await show(editor(second, 'notes.txt'))
  await until(() => field(node).textContent === 'the second project', 'the second text')
  await chord(node, 'z')
  expect(field(node).textContent).toBe('the second project')
  await chord(node, 's')
  expect(disk).toEqual([])
  expect(textOf(second, 'notes.txt')).toBe('the second project')
})

test('two projects already open keep a file of the same name each to itself, history and all', async () => {
  // The same folder on two computers: only the port tells the projects apart.
  const [first, second] = [
    project('/work/app', 'on the Mac'),
    project('/work/app', 'on the server'),
  ]
  await draftsOf(first).open('todo.txt')
  await draftsOf(second).open('todo.txt')
  const { node, show } = place()
  await show(editor(first, 'todo.txt'))
  await typed(node, ', changed')
  await show(editor(second, 'todo.txt'))
  await chord(node, 'z')
  expect(textOf(second, 'todo.txt')).toBe('on the server')
  // Back in the first, its own history is there: what was typed is undone.
  await show(editor(first, 'todo.txt'))
  expect(field(node).textContent).toBe('on the Mac, changed')
  await chord(node, 'z')
  expect(textOf(first, 'todo.txt')).toBe('on the Mac')
})

test('a file turned to its text in one project opens drawn in another', async () => {
  const [first, second] = [project('/work/one', '# One'), project('/work/two', '# Two')]
  const { node, show } = place()
  await show(editor(first, 'README.md'))
  await until(() => node.querySelector('h1') !== null, 'the drawn text')
  await act(async () => {
    const press = { key: 'v', code: 'KeyV', shiftKey: true, bubbles: true, cancelable: true }
    for (const held of [{ metaKey: true }, { ctrlKey: true }]) {
      const event = new page.KeyboardEvent('keydown', { ...press, ...held })
      node.querySelector('h1')?.dispatchEvent(event as unknown as Event)
    }
  })
  await until(() => node.querySelector('.cm-content') !== null, 'the text')
  await show(editor(second, 'README.md'))
  await until(() => (node.textContent ?? '').includes('Two'), 'the second text')
  expect(node.querySelectorAll('.cm-content').length).toBe(0)
  expect(node.querySelector('h1')?.textContent).toBe('Two')
})

const nothing = (): void => undefined

/** The first line of the editor's selection. */
function lineOf(node: HTMLElement): number {
  const view = EditorView.findFromDOM(field(node))
  if (view === null) throw new Error('no editor')
  return view.state.doc.lineAt(view.state.selection.main.from).number
}

type Drawn = ReturnType<typeof place>

/** The first project's file, asked for and never opened, is shown at the ask only in its own. */
async function shownInItsOwn(first: FilesPort, second: FilesPort, drawn: Drawn) {
  const { node, show } = drawn
  await show(editor(second, 'README.md'))
  await until(() => (node.textContent ?? '').includes('Two'), 'the second text')
  expect(node.querySelectorAll('.cm-content').length).toBe(0)
  await show(editor(first, 'README.md'))
  await until(() => node.querySelector('.cm-content') !== null, 'the first text')
  expect(lineOf(node)).toBe(3)
}

test('a line the chat asked of a file that never opened is not another project’s', async () => {
  const [first, second] = [
    project('/work/one', '# One\n\nend'),
    project('/work/two', '# Two\n\nend'),
  ]
  const asks = createWorkspaceAsks()
  function Asked() {
    useWorkspaceAsks(asks, {
      open: nothing,
      tabAt: () => null,
      showSide: nothing,
      root: first.root,
      files: first,
    })
    return null
  }
  const drawn = place()
  await drawn.show(<Asked />)
  await act(async () => asks.ask({ kind: 'file', path: 'README.md', lines: { start: 3, end: 3 } }))
  await shownInItsOwn(first, second, drawn)
})

test('a line an agent asked of a file that never opened is not another project’s', async () => {
  const [first, second] = [
    project('/work/one', '# One\n\nend'),
    project('/work/two', '# Two\n\nend'),
  ]
  const docs = createDocsStore({ getItem: () => null, setItem: nothing }, 'docs', nothing)
  const agents = docsWindow({ docs, files: () => first, terminals: () => [], relist: nothing })
  agents.openFile('c1', 'README.md', 3)
  await shownInItsOwn(first, second, place())
})

const drawing = async (): Promise<Bytes> => ({ data: new Uint8Array([1, 2, 3]) })

test('Open as Text of one project’s picture leaves another’s drawn', async () => {
  const first = project('/work/one', '<svg id="one"/>', [], drawing)
  const second = project('/work/two', '<svg id="two"/>', [], drawing)
  const drawn: { hands?: TreeHands | null } = {}
  function Tree() {
    const manage = { files: first, copy: nothing, renamed: nothing }
    drawn.hands = useTreeHands(manage, { open: nothing, reread: nothing, pick: nothing })
    return null
  }
  const { node, show } = place()
  await show(<Tree />)
  await act(async () => drawn.hands?.act('open-text', 'logo.svg', false))
  await show(editor(second, 'logo.svg'))
  await until(() => node.querySelector('img, .cm-content') !== null, 'the second file')
  expect(node.querySelectorAll('.cm-content').length).toBe(0)
  await show(editor(first, 'logo.svg'))
  await until(() => node.querySelector('.cm-content') !== null, 'the first text')
})

test('a picture of the first project is not drawn while the second’s is read', async () => {
  const picture: Bytes = { data: new Uint8Array([1, 2, 3]) }
  const first = project('/work/one', '', [], async () => picture)
  const second = project('/work/two', '', [], () => new Promise(() => undefined))
  const { node, show } = place()
  await show(<MediaView files={first} path="logo.png" changed={0} />)
  expect(node.querySelectorAll('img').length).toBe(1)
  await show(<MediaView files={second} path="logo.png" changed={0} />)
  expect(node.querySelectorAll('img').length).toBe(0)
})

const lines = (text: string): DiffFile =>
  ({
    path: 'a.ts',
    hunks: [{ header: '', lines: [{ kind: 'added', text }] }],
  }) as unknown as DiffFile

/** The readers of the same folder on some computer, with its own answer to a diff. */
const readers = (diff: () => Promise<DiffFile | null>) =>
  ({ files: project('/work/app', ''), diff }) as unknown as WorkspaceReaders

test('a diff of the same folder on another computer is read, never the first one’s', async () => {
  const { node, show } = place()
  await show(<DiffDoc readers={readers(async () => lines('on the Mac'))} path="a.ts" changed={0} />)
  expect(node.textContent).toContain('on the Mac')
  const waiting = readers(() => new Promise(() => undefined))
  await show(<DiffDoc readers={waiting} path="a.ts" changed={0} />)
  expect(node.textContent).not.toContain('on the Mac')
})

const gitOf = (status: () => Promise<GitStatusView>) => ({ status }) as unknown as WorkspaceReaders

/** The project's changed files, as the window knows them. */
function Changed(props: { readonly readers: WorkspaceReaders }) {
  const { files } = useGitStatus(props.readers, 0)
  return <p>{files.map((file) => file.path).join()}</p>
}

test('the changed files of the first project are not the second’s before its Git answers', async () => {
  const first = gitOf(
    async () =>
      ({ repository: true, branch: 'main', files: [{ path: 'a.ts' }] }) as unknown as GitStatusView,
  )
  const second = gitOf(() => new Promise(() => undefined))
  const { node, show } = place()
  await show(<Changed readers={first} />)
  expect(node.textContent).toBe('a.ts')
  await show(<Changed readers={second} />)
  expect(node.textContent).toBe('')
})
